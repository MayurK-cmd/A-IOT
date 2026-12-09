import "dotenv/config";
import express from "express";
import cors from "cors";
import http from "node:http";
import path from "node:path";
import { Server } from "socket.io";
import { createStore } from "./src/store.js";
import { buildRouter } from "./src/routes/api.js";
import { SignalService } from "./src/services/signalService.js";
import { ArduinoService } from "./src/services/arduinoService.js";

const PORT = Number(process.env.PORT) || 5000;
const MONGO_URI = process.env.MONGO_URI || "mongodb://127.0.0.1:27017/smart-traffic";
const AI_URL = (process.env.AI_SERVICE_URL || "http://127.0.0.1:8000").replace(/\/$/, "");

const settings = {
  confidenceThreshold: 0.45,
  stopLinePercent: 62,
  redDurationSec: 8,
  greenDurationSec: 8,
  signalMode: "auto",
  cameraSource: "webcam",
};

const app = express();
const httpServer = http.createServer(app);
const io = new Server(httpServer, { cors: { origin: ["http://localhost:5173", "http://127.0.0.1:5173"], methods: ["GET", "POST"] } });

app.use(cors({ origin: ["http://localhost:5173", "http://127.0.0.1:5173"] }));
app.use(express.json({ limit: "2mb" }));
app.use("/uploads", express.static(path.resolve("uploads")));

const store = await createStore(MONGO_URI, process.env.USE_MONGODB === "true");
const arduino = new ArduinoService((s) => io.emit("arduino:status", s));
arduino.connect();
// Signal <-> Arduino sync: every dashboard signal change also drives the
// physical LEDs. (The sketch's IR behaviour still overrides the LEDs the
// moment the IR state changes — original behaviour preserved.)
const signal = new SignalService(settings, (s) => {
  io.emit("signal:change", s);
  if (s.state === "RED") { arduino.send("RED_ON"); arduino.send("GREEN_OFF"); }
  else { arduino.send("GREEN_ON"); arduino.send("RED_OFF"); }
});

app.use("/api", buildRouter({ store, signal, arduino, settings, io, aiUrl: AI_URL }));
// JSON error handler (malformed JSON, multer errors, ...) — never leak HTML stack traces to the client.
app.use((err, _req, res, _next) => {
  const status = err.status || (err.name === "MulterError" ? 400 : 500);
  if (status >= 500) console.error("[api] unhandled:", err);
  res.status(status).json({ error: err.message || "Request failed" });
});
app.get("/", (_req, res) => res.json({ service: "Smart Traffic Backend", health: "/api/health", storage: store.mode }));

io.on("connection", (socket) => {
  socket.emit("signal:change", signal.status);
  socket.emit("arduino:status", arduino.status);
  socket.emit("settings:updated", settings);
  console.log(`[socket] client connected ${socket.id}`);
});

httpServer.listen(PORT, () => {
  console.log(`[backend] http://localhost:${PORT}  storage=${store.mode}  ai=${AI_URL}`);
});
