import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { apiGet, apiPost, createViolation, detectFrame, ocrImage, socket } from "../api.js";
import { VehicleTracker, canvasToBlob } from "../tracker.js";
import SignalBadge from "../components/SignalBadge.jsx";

const VEHICLE_COLORS = { car: "#1a6fd4", motorcycle: "#6941c6", bus: "#0e7c4f", truck: "#b54708", bicycle: "#027a48" };

export default function LiveMonitoring() {
  const videoRef = useRef(null);
  const overlayRef = useRef(null);
  const fileRef = useRef(null);
  const streamRef = useRef(null);
  const objectUrlRef = useRef(null);
  const trackerRef = useRef(new VehicleTracker());
  const inFlightRef = useRef(false);
  const signalRef = useRef("GREEN");
  const settingsRef = useRef({ confidenceThreshold: 0.45, stopLinePercent: 62 });
  const runningRef = useRef(false);

  const [mode, setMode] = useState("webcam"); // webcam | upload
  const [running, setRunning] = useState(false);
  const [signal, setSignal] = useState(null);
  const [settings, setSettings] = useState(settingsRef.current);
  const [cameras, setCameras] = useState([]);
  const [cameraId, setCameraId] = useState("");
  const [uploadName, setUploadName] = useState("");
  const [loopVideo, setLoopVideo] = useState(true);
  const [tracked, setTracked] = useState([]);
  const [inferenceMs, setInferenceMs] = useState(null);
  const [sessionViolations, setSessionViolations] = useState(0);
  const [banner, setBanner] = useState(null); // {kind,text}
  const [log, setLog] = useState([]);
  const [hasSource, setHasSource] = useState(false);

  const pushLog = useCallback((text, kind = "") => {
    setLog((l) => [`${new Date().toLocaleTimeString()} — ${text}`, ...l].slice(0, 30));
    void kind;
  }, []);

  // ---- signal / settings via socket + REST -----------------------------------
  useEffect(() => {
    apiGet("/settings").then((s) => { settingsRef.current = s; setSettings(s); }).catch(() => {});
    apiGet("/signal").then((s) => { signalRef.current = s.state; setSignal(s); }).catch(() => {});
    const onSignal = (s) => { signalRef.current = s.state; setSignal(s); };
    const onSettings = (s) => { settingsRef.current = s; setSettings(s); };
    socket.on("signal:change", onSignal);
    socket.on("settings:updated", onSettings);
    return () => { socket.off("signal:change", onSignal); socket.off("settings:updated", onSettings); };
  }, []);

  useEffect(() => { runningRef.current = running; }, [running]);

  const drawOverlay = useCallback((trackedNow, videoW, videoH) => {
    const canvas = overlayRef.current;
    if (!canvas) return;
    canvas.width = videoW; canvas.height = videoH;
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, videoW, videoH);
    const lineY = (videoH * settingsRef.current.stopLinePercent) / 100;

    // Virtual stop line
    ctx.strokeStyle = "#d92d20"; ctx.lineWidth = Math.max(2, videoW / 320); ctx.setLineDash([14, 8]);
    ctx.beginPath(); ctx.moveTo(0, lineY); ctx.lineTo(videoW, lineY); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = "#d92d20";
    ctx.font = `700 ${Math.max(14, videoW / 46)}px Segoe UI, sans-serif`;
    ctx.fillText("STOP LINE", 12, Math.max(20, lineY - 10));

    for (const t of trackedNow) {
      const { x, y, width, height } = t.bbox;
      const color = VEHICLE_COLORS[t.label] || "#1a6fd4";
      ctx.strokeStyle = color; ctx.lineWidth = Math.max(2, videoW / 380);
      ctx.strokeRect(x, y, width, height);
      const label = `${t.label} #${t.trackId} ${Math.round(t.confidence * 100)}%`;
      ctx.font = `600 ${Math.max(13, videoW / 52)}px Segoe UI, sans-serif`;
      const w = ctx.measureText(label).width + 12;
      ctx.fillStyle = color;
      ctx.fillRect(x, Math.max(0, y - 24), w, 22);
      ctx.fillStyle = "#fff";
      ctx.fillText(label, x + 6, Math.max(16, y - 8));
    }
  }, []);

  // ---- one detection cycle ------------------------------------------------------
  const processFrame = useCallback(async () => {
    const video = videoRef.current;
    if (!video || video.readyState < 2 || video.videoWidth === 0 || inFlightRef.current || !runningRef.current) return;
    inFlightRef.current = true;
    try {
      const scale = Math.min(1, 960 / video.videoWidth);
      const w = Math.round(video.videoWidth * scale), h = Math.round(video.videoHeight * scale);
      const cap = document.createElement("canvas");
      cap.width = w; cap.height = h;
      const ctx = cap.getContext("2d");
      ctx.drawImage(video, 0, 0, w, h);
      const blob = await canvasToBlob(cap);
      if (!blob) return;

      const result = await detectFrame(blob, settingsRef.current.confidenceThreshold);
      setInferenceMs(Math.round(result.inferenceMs ?? 0));
      const canvasScaleX = video.videoWidth / w, canvasScaleY = video.videoHeight / h;
      const detections = (result.detections || []).map((d) => ({
        ...d,
        bbox: { x: d.bbox.x * canvasScaleX, y: d.bbox.y * canvasScaleY, width: d.bbox.width * canvasScaleX, height: d.bbox.height * canvasScaleY },
      }));

      const stopLineY = (video.videoHeight * settingsRef.current.stopLinePercent) / 100;
      const { tracked: nowTracked, crossings } = trackerRef.current.update(
        detections.map((d) => ({ label: d.label, confidence: d.confidence, bbox: d.bbox })),
        stopLineY, signalRef.current
      );
      setTracked(nowTracked);
      drawOverlay(nowTracked, video.videoWidth, video.videoHeight);
      if (detections.length) {
        socket.emit("client:detections", { count: detections.length });
        apiPost("/vehicles/detections", { detections }).catch(() => {});
      }

      for (const c of crossings) {
        if (!c.isViolation) {
          pushLog(`#${c.trackId} ${c.label} crossed the stop line on ${signalRef.current} — safe, no violation (green LED blink).`);
          // Safe crossing -> backend blinks the green LED on the Arduino rig.
          apiPost("/vehicles/crossings", { vehicleType: c.label, confidence: c.confidence, trackId: c.trackId }).catch(() => {});
          continue;
        }
        // RED-light violation: capture evidence (this frame), OCR, persist.
        pushLog(`⚠ VIOLATION: #${c.trackId} ${c.label} crossed on RED — capturing evidence…`);
        setBanner({ kind: "red", text: `🚨 Red-light violation detected — ${c.label} (#${c.trackId}) crossed the stop line on RED.` });
        const ocr = await ocrImage(blob, { x: c.bbox.x * scale, y: c.bbox.y * scale, width: c.bbox.width * scale, height: c.bbox.height * scale })
          .catch(() => ({ vehicleNumber: null }));
        try {
          const saved = await createViolation({
            vehicleType: c.label,
            vehicleNumber: ocr.vehicleNumber || null,
            violationType: "RED_LIGHT_JUMPING",
            confidence: c.confidence,
            signalState: "RED",
            cameraSource: mode === "upload" ? `upload:${uploadName || "video"}` : settingsRef.current.cameraSource || "webcam",
            evidenceBlob: blob,
            bbox: c.bbox,
            trackId: c.trackId,
          });
          setSessionViolations((n) => n + 1);
          pushLog(`Saved violation ${saved._id?.slice(-6) ?? ""} — plate: ${saved.vehicleNumber || "not read (OCR unavailable)"}.`);
          setBanner({ kind: "red", text: `🚨 Violation recorded: ${c.label}${saved.vehicleNumber ? ` · ${saved.vehicleNumber}` : " · plate not read"}. See Violations page.` });
        } catch (err) {
          pushLog(`Failed to save violation: ${err.response?.data?.error || err.message}`);
          setBanner({ kind: "amber", text: "Violation detected but saving failed — check the backend is running." });
        }
      }
    } catch (err) {
      const detail = err.response?.data?.detail || err.response?.data?.error || err.message;
      setBanner({ kind: "amber", text: `AI service unreachable (${detail}). Start it: cd ai-service && uvicorn main:app --port 8000` });
    } finally {
      inFlightRef.current = false;
    }
  }, [drawOverlay, mode, pushLog, uploadName]);

  useEffect(() => {
    if (!running) return;
    const id = setInterval(processFrame, 450);
    return () => clearInterval(id);
  }, [running, processFrame]);

  // ---- camera / upload control ---------------------------------------------------
  const refreshCameras = async () => {
    try {
      const devs = await navigator.mediaDevices.enumerateDevices();
      setCameras(devs.filter((d) => d.kind === "videoinput"));
    } catch { /* permission not granted yet */ }
  };

  const stopAll = useCallback(() => {
    runningRef.current = false;
    setRunning(false);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    objectUrlRef.current = null;
    const v = videoRef.current;
    if (v) { v.pause(); v.removeAttribute("src"); }
    setHasSource(false);
    setTracked([]);
    trackerRef.current.reset();
    const canvas = overlayRef.current;
    if (canvas) canvas.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
  }, []);

  useEffect(() => () => stopAll(), [stopAll]);

  const startWebcam = async () => {
    stopAll();
    setBanner(null);
    try {
      const constraints = cameraId
        ? { video: { deviceId: { exact: cameraId } }, audio: false }
        : { video: { facingMode: { ideal: "environment" } }, audio: false };
      let stream;
      try { stream = await navigator.mediaDevices.getUserMedia(constraints); }
      catch { stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false }); }
      streamRef.current = stream;
      const video = videoRef.current;
      video.srcObject = stream;
      video.muted = true; video.playsInline = true;
      await video.play();
      setHasSource(true);
      setRunning(true);
      await refreshCameras();
      pushLog("Webcam started. Detection runs while the signal page is open — keep this tab focused.");
      setBanner({ kind: "green", text: "Camera live. Drive a vehicle across the red stop line while the signal is RED to record a violation." });
    } catch (err) {
      setBanner({ kind: "red", text: `Camera access failed: ${err.message}. Allow camera permission, or use video upload instead. (Serving over HTTPS or localhost is required for getUserMedia.)` });
    }
  };

  const onUpload = async (file) => {
    if (!file) return;
    stopAll();
    setBanner(null);
    const url = URL.createObjectURL(file);
    objectUrlRef.current = url;
    setUploadName(file.name);
    const video = videoRef.current;
    video.srcObject = null;
    video.src = url;
    video.loop = loopVideo;
    video.muted = true; video.playsInline = true;
    try {
      await video.play();
      setHasSource(true);
      setRunning(true);
      pushLog(`Video loaded: ${file.name}. Frames are analysed while it plays.`);
      setBanner({ kind: "green", text: "Video playing — vehicles crossing the stop line on RED will be recorded." });
    } catch (err) {
      setBanner({ kind: "red", text: `Could not play this video: ${err.message}` });
    }
  };

  const forceSignal = (state) =>
    apiPost("/signal/set", { state, mode: "manual" }).then((s) => { signalRef.current = s.state; setSignal(s); }).catch(() => {});

  return (
    <>
      <h1>Live Monitoring</h1>
      <p className="subtitle">Webcam, mobile camera or uploaded video → YOLO detection → stop-line tracker → evidence + OCR.</p>
      {banner && <div className={`alert-banner ${banner.kind}`}>{banner.text}</div>}

      <div className="grid two-col" style={{ alignItems: "start" }}>
        <div>
          <div className="monitor-wrap">
            <video ref={videoRef} />
            <canvas ref={overlayRef} className="overlay" />
            {!hasSource && (
              <div className="monitor-placeholder">
                <div>
                  <div style={{ fontSize: 36, marginBottom: 8 }}>📷</div>
                  No camera feed yet.<br />Start your webcam or upload a road video to begin.
                </div>
              </div>
            )}
          </div>

          <div className="card" style={{ marginTop: 16 }}>
            <h2>Source controls</h2>
            <div className="btn-row" style={{ marginBottom: 12 }}>
              <button className={`btn ${mode === "webcam" ? "primary" : ""}`} onClick={() => setMode("webcam")}>Webcam / mobile camera</button>
              <button className={`btn ${mode === "upload" ? "primary" : ""}`} onClick={() => { setMode("upload"); fileRef.current?.click(); }}>Upload video</button>
              <input ref={fileRef} type="file" accept="video/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) onUpload(f); e.target.value = ""; }} />
              <label className="stat-sub"><input type="checkbox" checked={loopVideo} onChange={(e) => { setLoopVideo(e.target.checked); if (videoRef.current) videoRef.current.loop = e.target.checked; }} /> Loop video</label>
            </div>

            {mode === "webcam" && (
              <div className="btn-row" style={{ marginBottom: 12 }}>
                <select className="input" value={cameraId} onChange={(e) => setCameraId(e.target.value)} aria-label="Select camera">
                  <option value="">Default camera (prefer rear/mobile)</option>
                  {cameras.map((c, i) => <option key={c.deviceId} value={c.deviceId}>{c.label || `Camera ${i + 1}`}</option>)}
                </select>
                <button className="btn small" onClick={refreshCameras}>Refresh cameras</button>
              </div>
            )}
            {mode === "upload" && <p className="stat-sub">Selected: {uploadName || "none — choose a video file above"}</p>}

            <div className="btn-row">
              {mode === "webcam"
                ? <button className="btn primary" onClick={startWebcam} disabled={running}>▶ Start camera</button>
                : <button className="btn primary" onClick={() => fileRef.current?.click()}>▶ Choose &amp; play video</button>}
              <button className="btn danger" onClick={stopAll} disabled={!running && !hasSource}>■ Stop</button>
              <span className={`pill ${running ? "green" : "grey"}`}><span className={`dot ${running ? "green" : "grey"}`} />{running ? "Monitoring" : "Idle"}</span>
            </div>
            <p className="stat-sub" style={{ marginTop: 10 }}>
              Tip for a believable demo: prop the phone/laptop facing the road or a screen playing traffic footage,
              set the stop line in Settings, force RED from the panel below, then let a vehicle cross.
            </p>
          </div>
        </div>

        <div className="grid">
          <SignalBadge signal={signal} />
          <div className="card">
            <h2>Signal control</h2>
            <div className="btn-row">
              <button className="btn danger" onClick={() => forceSignal("RED")}>Force RED</button>
              <button className="btn success" onClick={() => forceSignal("GREEN")}>Force GREEN</button>
              <Link className="btn" to="/settings">Timing settings</Link>
            </div>
            <p className="stat-sub" style={{ marginTop: 10 }}>The signal shown here is the same state the tracker checks at the crossing instant.</p>
          </div>

          <div className="card">
            <h2>This session</h2>
            <dl className="kv">
              <dt>Vehicles in frame</dt><dd>{tracked.length}</dd>
              <dt>Last inference</dt><dd>{inferenceMs != null ? `${inferenceMs} ms` : "—"}</dd>
              <dt>Violations saved</dt><dd style={{ color: "var(--red)" }}>{sessionViolations}</dd>
              <dt>Confidence</dt><dd>{Math.round((settings.confidenceThreshold ?? 0.45) * 100)}%</dd>
              <dt>Stop line</dt><dd>{settings.stopLinePercent}% from top</dd>
            </dl>
            {tracked.length > 0 && (
              <div className="btn-row" style={{ marginTop: 12 }}>
                {tracked.map((t) => (
                  <span key={t.trackId} className="pill grey" style={{ borderColor: VEHICLE_COLORS[t.label] }}>
                    #{t.trackId} {t.label} {Math.round(t.confidence * 100)}%
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="card">
            <h2>Detection event log</h2>
            <div className="event-log">
              {log.length === 0 ? <p className="stat-sub">Events will appear here (safe crossings, violations, errors).</p>
                : log.map((l, i) => <div key={i}>{l}</div>)}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
