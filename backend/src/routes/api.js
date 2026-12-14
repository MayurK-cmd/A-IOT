import { Router } from "express";
import axios from "axios";
import multer from "multer";
import path from "node:path";
import fs from "node:fs";
import { VIOLATION_STATUSES, VIOLATION_TYPES } from "../models/Violation.js";

const uploadDir = path.resolve("uploads");
fs.mkdirSync(uploadDir, { recursive: true });

const storage = multer.diskStorage({
  destination: uploadDir,
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname || ".jpg") || ".jpg";
    cb(null, `evidence-${Date.now()}-${Math.round(Math.random() * 1e6)}${ext}`);
  },
});
const upload = multer({
  storage,
  limits: { fileSize: 25 * 1024 * 1024 },
  fileFilter: (_req, file, cb) =>
    /image\/(jpeg|png|webp)|video\//.test(file.mimetype) ? cb(null, true) : cb(new Error("Only image/video uploads allowed")),
});
const frameUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

export function buildRouter({ store, signal, arduino, settings, io, aiUrl }) {
  const r = Router();

  const aiError = (res, err, label) => {
    const detail = err.response?.data?.detail || err.message;
    console.error(`[ai] ${label}: ${detail}`);
    res.status(502).json({ error: `AI service unavailable: ${label}`, detail });
  };

  r.get("/health", (_req, res) =>
    res.json({
      status: "ok", service: "backend", storage: store.mode,
      signal: signal.status, arduino: arduino.status, aiServiceUrl: aiUrl,
      uptimeSec: Math.round(process.uptime()),
    })
  );

  // ---- Dashboard / analytics -------------------------------------------------
  r.get("/stats/dashboard", async (_req, res) => {
    const s = await store.stats();
    res.json({ ...s, totalVehiclesDetected: signal.totalVehiclesDetected, signal: signal.status, arduino: arduino.status });
  });
  r.get("/stats/analytics", async (req, res) => {
    const days = Math.min(30, Math.max(1, Number(req.query.days) || 7));
    const a = await store.analytics(days);
    res.json({ ...a, totalVehiclesDetected: signal.totalVehiclesDetected });
  });

  // ---- Safe stop-line crossings (no violation) --------------------------------
  // The client tracker calls this when a vehicle crosses on GREEN. The only
  // hardware effect is the green LED blink (no violation record is stored).
  r.post("/vehicles/crossings", (req, res) => {
    const b = req.body || {};
    const payload = {
      vehicleType: b.vehicleType || "car",
      confidence: b.confidence !== undefined ? Number(b.confidence) : null,
      trackId: b.trackId ?? null,
      signalState: "GREEN",
      timestamp: new Date().toISOString(),
    };
    const led = arduino.send("BLINK_GREEN");
    io.emit("vehicle:safe-crossing", payload);
    res.status(202).json({ accepted: true, led, ...payload });
  });

  // ---- Vehicle detection events (from AI / client tracker) -------------------
  r.post("/vehicles/detections", (req, res) => {
    const detections = Array.isArray(req.body?.detections) ? req.body.detections : [];
    signal.totalVehiclesDetected += detections.length;
    const payload = { detections, signal: signal.status, timestamp: new Date().toISOString() };
    io.emit("vehicle:detection", payload);
    res.status(202).json({ accepted: detections.length, ...payload });
  });

  // ---- Violations --------------------------------------------------------------
  r.post("/violations", upload.single("evidence"), async (req, res) => {
    try {
      const b = req.body || {};
      const violationType = VIOLATION_TYPES.includes(b.violationType) ? b.violationType : "RED_LIGHT_JUMPING";
      const record = await store.create({
        vehicleType: b.vehicleType || "car",
        vehicleNumber: b.vehicleNumber ? String(b.vehicleNumber).trim().toUpperCase() : null,
        violationType,
        timestamp: b.timestamp ? new Date(b.timestamp) : new Date(),
        evidenceImage: req.file ? `/uploads/${req.file.filename}` : null,
        confidence: b.confidence !== undefined && b.confidence !== "" ? Number(b.confidence) : null,
        signalState: b.signalState === "GREEN" ? "GREEN" : "RED",
        cameraSource: b.cameraSource || "webcam",
        status: "PENDING",
        bbox: b.bbox ? safeJson(b.bbox) : null,
        trackId: b.trackId || null,
      });
      io.emit("violation:new", record);
      // Violation event -> red LED blinks (+ buzzer) on the Arduino rig.
      const led = arduino.send("BLINK_RED");
      res.status(201).json({ ...record, ledBlink: led });
    } catch (err) {
      console.error("[violations] create:", err);
      res.status(400).json({ error: err.message });
    }
  });

  r.get("/violations", async (req, res) => {
    const result = await store.list({
      search: req.query.search || "", type: req.query.type || "", status: req.query.status || "",
      page: req.query.page, limit: req.query.limit,
    });
    res.json(result);
  });

  r.get("/violations/:id", async (req, res) => {
    const v = await store.getById(req.params.id);
    return v ? res.json(v) : res.status(404).json({ error: "Violation not found" });
  });

  r.patch("/violations/:id/status", async (req, res) => {
    const status = String(req.body?.status || "").toUpperCase();
    if (!VIOLATION_STATUSES.includes(status)) return res.status(422).json({ error: `status must be one of ${VIOLATION_STATUSES.join(", ")}` });
    const v = await store.updateStatus(req.params.id, status);
    if (!v) return res.status(404).json({ error: "Violation not found" });
    io.emit("violation:updated", v);
    res.json(v);
  });

  r.delete("/violations/:id", async (req, res) => {
    const ok = await store.remove(req.params.id);
    return ok ? res.status(204).end() : res.status(404).json({ error: "Violation not found" });
  });

  // ---- Signal ------------------------------------------------------------------
  r.get("/signal", (_req, res) => res.json(signal.status));
  r.post("/signal/set", (req, res) => {
    const state = String(req.body?.state || "").toUpperCase();
    if (!["RED", "GREEN"].includes(state)) return res.status(422).json({ error: "state must be RED or GREEN" });
    res.json(signal.set(state, req.body?.mode || null));
  });

  // ---- Settings ------------------------------------------------------------------
  r.get("/settings", (_req, res) => res.json(settings));
  r.put("/settings", (req, res) => {
    const b = req.body || {};
    if (b.confidenceThreshold !== undefined) settings.confidenceThreshold = clamp(Number(b.confidenceThreshold), 0.05, 0.95, settings.confidenceThreshold);
    if (b.stopLinePercent !== undefined) settings.stopLinePercent = clamp(Number(b.stopLinePercent), 5, 95, settings.stopLinePercent);
    if (b.redDurationSec !== undefined) settings.redDurationSec = clamp(Number(b.redDurationSec), 1, 120, settings.redDurationSec);
    if (b.greenDurationSec !== undefined) settings.greenDurationSec = clamp(Number(b.greenDurationSec), 1, 120, settings.greenDurationSec);
    if (b.cameraSource !== undefined) settings.cameraSource = String(b.cameraSource);
    if (["auto", "manual"].includes(b.signalMode)) {
      settings.signalMode = b.signalMode;
      if (b.signalMode === "manual" && b.signalState) signal.set(b.signalState, "manual");
    }
    signal.settings = settings;
    signal.applySettings();
    io.emit("settings:updated", settings);
    res.json(settings);
  });

  // ---- Arduino --------------------------------------------------------------------
  r.get("/arduino/status", (_req, res) => res.json(arduino.status));
  r.post("/arduino/command", (req, res) => {
    const result = arduino.send(req.body?.command || "");
    res.status(result.ok ? 200 : 503).json({ ...result, arduino: arduino.status });
  });

  // ---- System / AI proxy -------------------------------------------------------------
  r.get("/system/status", async (_req, res) => {
    let ai = { reachable: false };
    try { ai = { reachable: true, ...(await axios.get(`${aiUrl}/health`, { timeout: 3000 })).data }; }
    catch (e) { ai = { reachable: false, error: e.message }; }
    res.json({ signal: signal.status, arduino: arduino.status, ai, storage: store.mode, camera: settings.cameraSource, totalVehiclesDetected: signal.totalVehiclesDetected });
  });

  r.post("/ai/detect", frameUpload.single("file"), async (req, res) => {
    if (!req.file) return res.status(422).json({ error: "No frame uploaded (field: file)" });
    const form = new FormData();
    form.append("file", new Blob([req.file.buffer], { type: req.file.mimetype || "image/jpeg" }), "frame.jpg");
    form.append("confidence", String(req.body?.confidence ?? settings.confidenceThreshold));
    try {
      const { data } = await axios.post(`${aiUrl}/detect`, form, { timeout: 20000, headers: { "Content-Type": "multipart/form-data" } });
      const detections = data.detections || [];
      signal.totalVehiclesDetected += detections.length;
      res.json(data);
    } catch (err) { aiError(res, err, "detect"); }
  });

  r.post("/ai/ocr", frameUpload.single("file"), async (req, res) => {
    if (!req.file) return res.status(422).json({ error: "No image uploaded (field: file)" });
    const form = new FormData();
    form.append("file", new Blob([req.file.buffer], { type: req.file.mimetype || "image/jpeg" }), "plate.jpg");
    if (req.body?.bbox) form.append("bbox", String(req.body.bbox));
    try {
      const { data } = await axios.post(`${aiUrl}/ocr`, form, { timeout: 30000, headers: { "Content-Type": "multipart/form-data" } });
      res.json(data);
    } catch (err) { aiError(res, err, "ocr"); }
  });

  return r;
}

function safeJson(v) { try { return typeof v === "string" ? JSON.parse(v) : v; } catch { return null; } }
function clamp(n, lo, hi, fallback) { return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback; }
