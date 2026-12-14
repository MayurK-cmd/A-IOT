import { useEffect, useState } from "react";
import { apiGet, apiPut, apiPost } from "../api.js";
import SignalBadge from "../components/SignalBadge.jsx";

export default function Settings() {
  const [form, setForm] = useState(null);
  const [cameras, setCameras] = useState([]);
  const [signal, setSignal] = useState(null);
  const [arduino, setArduino] = useState(null);
  const [msg, setMsg] = useState("");

  const load = async () => {
    try {
      setForm(await apiGet("/settings"));
      setSignal(await apiGet("/signal"));
      setArduino(await apiGet("/arduino/status"));
    } catch { setMsg("Backend unreachable — settings cannot be loaded."); }
  };

  useEffect(() => {
    load();
    navigator.mediaDevices?.enumerateDevices()
      .then((devs) => setCameras(devs.filter((d) => d.kind === "videoinput")))
      .catch(() => {});
  }, []);

  const save = async (e) => {
    e.preventDefault();
    try {
      const saved = await apiPut("/settings", {
        confidenceThreshold: Number(form.confidenceThreshold),
        stopLinePercent: Number(form.stopLinePercent),
        redDurationSec: Number(form.redDurationSec),
        greenDurationSec: Number(form.greenDurationSec),
        signalMode: form.signalMode,
        cameraSource: form.cameraSource,
        signalState: signal?.state,
      });
      setForm(saved);
      setSignal(await apiGet("/signal"));
      setMsg(`Saved at ${new Date().toLocaleTimeString()}. Values apply to the next Live Monitoring session immediately.`);
    } catch (err) { setMsg(`Save failed: ${err.response?.data?.error || err.message}`); }
  };

  const setField = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const forceSignal = (state) =>
    apiPost("/signal/set", { state, mode: "manual" }).then((s) => { setSignal(s); setForm((f) => ({ ...f, signalMode: "manual" })); }).catch(() => setMsg("Could not set signal."));

  if (!form) return <p className="empty">{msg || "Loading settings…"}</p>;

  return (
    <>
      <h1>Settings</h1>
      <p className="subtitle">Detection threshold, virtual stop line, signal timing and hardware status.</p>
      {msg && <div className="alert-banner grey">{msg}</div>}

      <div className="grid two-col" style={{ alignItems: "start" }}>
        <form className="card" onSubmit={save}>
          <h2>Detection &amp; stop line</h2>
          <div className="grid">
            <label className="field">
              Detection confidence threshold: {(Number(form.confidenceThreshold) * 100).toFixed(0)}%
              <input type="range" min="0.1" max="0.9" step="0.05" value={form.confidenceThreshold}
                onChange={(e) => setField("confidenceThreshold", e.target.value)} />
              <small>Lower = more sensitive (more false positives). 45% is a good default.</small>
            </label>
            <label className="field">
              Virtual stop-line position (from top): {form.stopLinePercent}%
              <input type="range" min="10" max="90" step="1" value={form.stopLinePercent}
                onChange={(e) => setField("stopLinePercent", e.target.value)} />
              <small>Place it just before the zebra crossing / junction entry in your camera view.</small>
            </label>
            <label className="field">
              Camera source label
              <select className="input" value={form.cameraSource} onChange={(e) => setField("cameraSource", e.target.value)}>
                <option value="webcam">Laptop webcam</option>
                <option value="mobile">Mobile camera (browser)</option>
                <option value="upload">Uploaded video</option>
              </select>
              <small>
                {cameras.length ? `${cameras.length} video device(s) visible to this browser:` : "Camera devices become visible after browser permission is granted on Live Monitoring."}
                {cameras.map((c, i) => <div key={c.deviceId || i} className="mono">• {c.label || `Camera ${i + 1}`}</div>)}
              </small>
            </label>
          </div>

          <h2 style={{ marginTop: 24 }}>Traffic signal</h2>
          <div className="grid" style={{ gridTemplateColumns: "1fr 1fr" }}>
            <label className="field">Mode
              <select className="input" value={form.signalMode} onChange={(e) => setField("signalMode", e.target.value)}>
                <option value="auto">Auto cycle</option>
                <option value="manual">Manual</option>
              </select>
            </label>
            <label className="field">Red duration (sec)
              <input className="input" type="number" min="1" max="120" value={form.redDurationSec}
                onChange={(e) => setField("redDurationSec", e.target.value)} />
            </label>
            <label className="field">Green duration (sec)
              <input className="input" type="number" min="1" max="120" value={form.greenDurationSec}
                onChange={(e) => setField("greenDurationSec", e.target.value)} />
            </label>
          </div>
          <div className="btn-row" style={{ marginTop: 20 }}>
            <button className="btn primary" type="submit">Save settings</button>
          </div>
        </form>

        <div className="grid">
          <SignalBadge signal={signal} />
          <section className="card">
            <h2>Manual signal control</h2>
            <div className="btn-row">
              <button className="btn danger" onClick={() => forceSignal("RED")}>Force RED</button>
              <button className="btn success" onClick={() => forceSignal("GREEN")}>Force GREEN</button>
            </div>
            <p className="stat-sub" style={{ marginTop: 10 }}>Manual control is what you use when demonstrating with your own LED rig, or when you want to hold RED while a vehicle approaches the line.</p>
          </section>
          <section className="card">
            <h2>Arduino UNO (USB serial)</h2>
            <dl className="kv">
              <dt>Connection</dt><dd>{arduino?.connected ? `Connected (${arduino.port})` : "Not connected"}</dd>
              <dt>IR sensor (D8)</dt><dd>{arduino?.irPresent === null || arduino?.irPresent === undefined ? "Unknown" : arduino.irPresent ? "Object present" : "Clear"}</dd>
              <dt>Object LED (D4, yellow)</dt><dd>{arduino?.irPresent ? "🟡 ON (object detected)" : "OFF (no object)"}</dd>
              <dt>Last event</dt><dd className="mono" style={{ fontWeight: 400 }}>{arduino?.lastEvent || "—"}</dd>
              <dt>Error</dt><dd style={{ fontWeight: 400 }}>{arduino?.error || "—"}</dd>
            </dl>
            <p className="stat-sub" style={{ marginTop: 10 }}>The IR sensor is a hardware presence input only — it never creates a violation by itself. Violations come exclusively from the camera + stop-line logic.</p>
            <div className="btn-row">
              <button className="btn small" onClick={() => apiPost("/arduino/command", { command: "BLINK_RED" }).catch(() => {})}>🔴 Blink red (violation)</button>
              <button className="btn small" onClick={() => apiPost("/arduino/command", { command: "BLINK_GREEN" }).catch(() => {})}>🟢 Blink green (safe)</button>
              <button className="btn small" onClick={() => apiPost("/arduino/command", { command: "RED_ON" }).catch(() => {})}>Red LED on</button>
              <button className="btn small" onClick={() => apiPost("/arduino/command", { command: "GREEN_ON" }).catch(() => {})}>Green LED on</button>
              <button className="btn small" onClick={() => apiPost("/arduino/command", { command: "BUZZER_OFF" }).catch(() => {})}>Buzzer off</button>
              <button className="btn small" onClick={() => apiPost("/arduino/command", { command: "STATUS" }).then(() => setTimeout(load, 400)).catch(() => {})}>Request status</button>
            </div>
          </section>
        </div>
      </div>
    </>
  );
}
