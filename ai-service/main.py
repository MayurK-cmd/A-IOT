"""FastAPI AI service: YOLO vehicle detection + plate OCR.

Run:  uvicorn main:app --host 0.0.0.0 --port 8000
"""
import base64
import io

import cv2
import numpy as np
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from PIL import Image
from pydantic import BaseModel

import detector
import ocr
from tracker import CrossingTracker

app = FastAPI(title="Smart Traffic AI Service", version="1.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)

_sessions = {}  # sessionId -> CrossingTracker (server-side reference tracker)


def _decode_image(raw: bytes):
    arr = np.frombuffer(raw, dtype=np.uint8)
    img = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if img is None:
        raise HTTPException(422, "Could not decode image (send JPEG/PNG).")
    return img


@app.get("/health")
def health():
    return {
        "status": "ok",
        "service": "ai-service",
        "yolo": detector.model_status(),
        "ocrEngines": ocr.ocr_available(),
        "note": "OCR returns null vehicleNumber when no engine is installed; that is expected, not faked.",
    }


@app.post("/detect")
async def detect_endpoint(
    file: UploadFile = File(...),
    confidence: float = Form(0.45),
    sessionId: str = Form(None),
    stopLinePercent: float = Form(62.0),
    signalState: str = Form("GREEN"),
):
    """Detect vehicles in one frame. If sessionId is given, also runs the
    server-side crossing tracker and returns any new RED-light events."""
    img = _decode_image(await file.read())
    try:
        detections, inference_ms = detector.detect(img, confidence)
    except RuntimeError as exc:
        raise HTTPException(503, str(exc))
    result = {
        "detections": detections,
        "imageSize": {"width": int(img.shape[1]), "height": int(img.shape[0])},
        "inferenceMs": inference_ms,
        "crossingEvents": [],
    }
    if sessionId:
        line_y = img.shape[0] * (stopLinePercent / 100.0)
        tracker = _sessions.get(sessionId)
        if tracker is None:
            tracker = _sessions[sessionId] = CrossingTracker(line_y)
        tracker.stop_line_y = line_y
        result["crossingEvents"] = tracker.update(detections, signalState)
    return result


class FrameRequest(BaseModel):
    imageBase64: str
    confidence: float = 0.45


@app.post("/detect/frame")
def detect_frame(req: FrameRequest):
    try:
        raw = base64.b64decode(req.imageBase64.split(",", 1)[-1])
    except Exception:
        raise HTTPException(422, "Invalid base64 image.")
    img = _decode_image(raw)
    try:
        detections, inference_ms = detector.detect(img, req.confidence)
    except RuntimeError as exc:
        raise HTTPException(503, str(exc))
    return {
        "detections": detections,
        "imageSize": {"width": int(img.shape[1]), "height": int(img.shape[0])},
        "inferenceMs": inference_ms,
    }


@app.post("/ocr")
async def ocr_endpoint(file: UploadFile = File(...), bbox: str = Form(None)):
    import json

    img = _decode_image(await file.read())
    parsed_bbox = None
    if bbox:
        try:
            parsed_bbox = json.loads(bbox)
        except Exception:
            parsed_bbox = None
    outcome = ocr.recognise_plate(img, parsed_bbox)
    return {"vehicleNumber": outcome["vehicleNumber"], "engine": outcome["engine"]}


@app.post("/ocr/image")
async def ocr_image_endpoint(file: UploadFile = File(...)):
    img = _decode_image(await file.read())
    outcome = ocr.recognise_plate(img)
    return {"vehicleNumber": outcome["vehicleNumber"], "engine": outcome["engine"]}


@app.get("/model/test-image")
def test_image_info():
    """Explains how to smoke-test detection without a camera."""
    return {
        "howTo": "POST a JPEG/PNG to /detect, e.g. curl -F file=@bus.jpg http://localhost:8000/detect",
        "tip": "Ultralytics sample: https://github.com/ultralytics/assets/releases/download/v0.0.0/bus.jpg",
        "pilAvailable": Image is not None,
        "cv2Version": cv2.__version__,
        "numpyVersion": np.__version__,
        "buffer": io.BytesIO() is not None,
    }
