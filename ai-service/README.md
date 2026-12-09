# AI Service (FastAPI + YOLO + OpenCV)

```bash
pip install -r requirements.txt
uvicorn main:app --host 0.0.0.0 --port 8000
```

| Endpoint | Description |
|---|---|
| `GET /health` | YOLO loaded?, OCR engines available? |
| `POST /detect` | multipart `file` (+ optional `confidence`, `sessionId`, `stopLinePercent`, `signalState`) → vehicle detections; with `sessionId`, also server-side crossing events |
| `POST /detect/frame` | JSON `{imageBase64, confidence}` → detections |
| `POST /ocr` | multipart `file` (+ optional `bbox` JSON) → `{vehicleNumber, engine}`; `null` if no OCR engine |
| `POST /ocr/image` | multipart `file` → OCR on the whole image |

Vehicles: car, motorcycle, bus, truck, bicycle (COCO classes). `yolov8n.pt` downloads on first use.

Tests: `python tests/test_tracker.py`
Real-detection smoke test: `curl -F file=@bus-test.jpg http://localhost:8000/detect`
(sample image: https://github.com/ultralytics/assets/releases/download/v0.0.0/bus.jpg)
