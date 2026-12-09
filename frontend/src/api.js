import axios from "axios";
import { io } from "socket.io-client";

const api = axios.create({ baseURL: "/api", timeout: 30000 });

export const socket = io("/", { transports: ["websocket", "polling"] });

export const apiGet = (url, params) => api.get(url, { params }).then((r) => r.data);
export const apiPost = (url, body, config) => api.post(url, body, config).then((r) => r.data);
export const apiPut = (url, body) => api.put(url, body).then((r) => r.data);
export const apiPatch = (url, body) => api.patch(url, body).then((r) => r.data);
export const apiDelete = (url) => api.delete(url).then((r) => r.data);

/** Detect vehicles in one captured frame (proxied by backend to FastAPI/YOLO). */
export function detectFrame(blob, confidence) {
  const form = new FormData();
  form.append("file", blob, "frame.jpg");
  form.append("confidence", String(confidence));
  return apiPost("/ai/detect", form, { headers: { "Content-Type": "multipart/form-data" }, timeout: 30000 });
}

/** OCR a cropped evidence image; backend proxies to the AI service. */
export function ocrImage(blob, bbox) {
  const form = new FormData();
  form.append("file", blob, "plate.jpg");
  if (bbox) form.append("bbox", JSON.stringify(bbox));
  return apiPost("/ai/ocr", form, { headers: { "Content-Type": "multipart/form-data" }, timeout: 35000 }).catch(() => ({ vehicleNumber: null }));
}

/** Create a violation record with evidence image (multipart). */
export function createViolation({ vehicleType, vehicleNumber, violationType, confidence, signalState, cameraSource, evidenceBlob, bbox, trackId }) {
  const form = new FormData();
  form.append("vehicleType", vehicleType || "car");
  if (vehicleNumber) form.append("vehicleNumber", vehicleNumber);
  form.append("violationType", violationType || "RED_LIGHT_JUMPING");
  form.append("confidence", String(confidence ?? ""));
  form.append("signalState", signalState || "RED");
  form.append("cameraSource", cameraSource || "webcam");
  if (bbox) form.append("bbox", JSON.stringify(bbox));
  if (trackId != null) form.append("trackId", String(trackId));
  if (evidenceBlob) form.append("evidence", evidenceBlob, "evidence.jpg");
  return apiPost("/violations", form, { headers: { "Content-Type": "multipart/form-data" } });
}

export default api;
