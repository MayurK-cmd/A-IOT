"""YOLO vehicle detection wrapper.

Loads yolov8n.pt lazily on first use (Ultralytics downloads it once).
Only COCO vehicle classes are returned. No synthetic/fake detections:
if the model cannot load, callers get an explicit error.
"""
import threading

VEHICLE_CLASSES = {2: "car", 3: "motorcycle", 5: "bus", 7: "truck", 1: "bicycle"}

_lock = threading.Lock()
_model = None
_model_error = None


def _load():
    global _model, _model_error
    if _model is not None or _model_error is not None:
        return _model, _model_error
    with _lock:
        if _model is not None or _model_error is not None:
            return _model, _model_error
        try:
            from ultralytics import YOLO

            _model = YOLO("yolov8n.pt")
        except Exception as exc:  # missing dep / no network on first download
            _model_error = f"{type(exc).__name__}: {exc}"
    return _model, _model_error


def model_status():
    model, err = _load()
    return {
        "loaded": model is not None,
        "model": "yolov8n.pt",
        "error": err,
        "vehicleClasses": list(VEHICLE_CLASSES.values()),
    }


def detect(image, confidence: float = 0.45):
    """image: BGR numpy array. Returns list of detections + metadata."""
    import time

    model, err = _load()
    if model is None:
        raise RuntimeError(f"YOLO model unavailable: {err}")
    start = time.time()
    results = model.predict(image, conf=max(0.05, min(0.95, confidence)), verbose=False)
    detections = []
    for r in results:
        for box in r.boxes:
            cls_id = int(box.cls[0])
            if cls_id not in VEHICLE_CLASSES:
                continue
            x1, y1, x2, y2 = [float(v) for v in box.xyxy[0]]
            detections.append(
                {
                    "label": VEHICLE_CLASSES[cls_id],
                    "classId": cls_id,
                    "confidence": round(float(box.conf[0]), 4),
                    "bbox": {
                        "x": round(x1, 1),
                        "y": round(y1, 1),
                        "width": round(x2 - x1, 1),
                        "height": round(y2 - y1, 1),
                    },
                }
            )
    return detections, round((time.time() - start) * 1000, 1)
