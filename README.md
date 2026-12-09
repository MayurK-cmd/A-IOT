# Smart Traffic Violation Detection using AIoT

Detects vehicles with YOLO, watches a **virtual stop line**, and records a violation
only when a tracked vehicle crosses that line **while the signal is RED** — capturing
evidence, attempting plate OCR, and persisting the record. An Arduino UNO (IR sensor,
red/green LEDs, buzzer) is integrated over USB serial as a *separate* hardware input.

> **Honest limitations (by design — no fake results anywhere):**
> - A vehicle merely appearing in frame is **never** a violation.
> - OCR returns `null` (plate "Not read") when no OCR engine is installed — the schema allows it.
> - **MongoDB is not needed.** The backend runs on an in-memory store by default
>   (violations reset on restart; `/api/health` reports `"storage": "memory"`).
>   Set `USE_MONGODB=true` + `MONGO_URI` in `backend/.env` only if you want persistence.
> - Without an Arduino plugged in, hardware status reports "not connected"; everything else still works.

## Architecture

```
Webcam / mobile camera / uploaded video
        │  (frames, ~2 fps)
        ▼
React dashboard ──POST /api/ai/detect──► Node backend ──► FastAPI AI service ──► YOLOv8 (vehicles)
        │  client tracker: stop-line crossing + RED?            │
        │  evidence frame ──► OCR (easyocr/pytesseract if present)
        ▼
POST /api/violations (evidence image) ──► in-memory store (optional MongoDB) ──► Socket.IO ──► dashboard (live)

Arduino UNO ⇄ USB serial (9600 baud) ⇄ Node backend (IR telemetry in, LED/buzzer commands out)
```

## Project structure

| Folder | Stack | Purpose |
|---|---|---|
| `frontend/` | React + Vite (JS), Recharts, Axios, Socket.IO client | Dashboard, Live Monitoring, Violations, Analytics, Settings |
| `backend/` | Node + Express, Socket.IO, Multer, serialport (Mongoose optional) | REST API, signal state machine, Arduino serial, evidence storage |
| `ai-service/` | Python + FastAPI, OpenCV, Ultralytics YOLO | `/health`, `/detect`, `/detect/frame`, `/ocr` |
| `arduino/` | Arduino C++ | `arduinocode.ino` = backend-integrated sketch (original behaviour + serial commands). Your original standalone sketch is preserved untouched at the repo root as `arduinocode.c` |

## Quick start (3 terminals — no database needed)

### 1. AI service (Python 3.10+)
```bash
cd ai-service
pip install -r requirements.txt
uvicorn main:app --host 0.0.0.0 --port 8000
```
First detection downloads `yolov8n.pt` (~6 MB) once. Smoke test:
```bash
curl -F file=@bus-test.jpg -F confidence=0.4 http://localhost:8000/detect
# -> {"detections":[{"label":"bus","confidence":0.87,...}], ...}
python tests/test_tracker.py   # stop-line logic unit tests
```
Optional OCR: `pip install easyocr` **or** install Tesseract + `pip install pytesseract`.

### 2. Backend (Node 18+)
```bash
cd backend
cp .env.example .env     # AI_SERVICE_URL=http://127.0.0.1:8000, USE_MONGODB=false, optional ARDUINO_PORT=COM3
npm install
npm start                # http://localhost:5000  (check /api/health)
```

### 3. Frontend
```bash
cd frontend
npm install
npm run dev              # http://localhost:5173  (Vite proxies /api, /uploads, /socket.io → :5000)
```

### 4. Arduino
Open `arduino/arduinocode.ino` in the Arduino IDE → select **Arduino Uno** → Upload. (Your original `arduinocode.c` at the repo root still works standalone exactly as before.)
Plug the UNO in via USB; start the backend and `/api/health` should show `"arduino": {"connected": true, ...}`.
Pin map: IR sensor D8, Red LED D2, Green LED D3, Buzzer D12. The original IR behaviour
(red LED + buzzer on detection, green when clear) is preserved; the sketch additionally
emits JSON telemetry and accepts `RED_ON`, `GREEN_OFF`, `BUZZER_ON`, `STATUS`, … commands —
see the header comment in the sketch for exactly what changed and why.

## Try the full workflow
1. `http://localhost:5173/live` → **Start camera** (laptop/webcam, or a phone via the browser on the same origin over localhost/HTTPS), *or* **Upload video** of a road.
2. In **Settings**, set the stop-line position to sit just before the crossing in your view.
3. Force **RED** (Live page signal panel), let a vehicle cross the red dashed line → evidence is captured, OCR attempted, record appears live under **Violations** and on the **Dashboard**.
4. Crossing on **GREEN** is logged as a safe crossing in the event log — not a violation.

## API summary (backend, port 5000)
`GET /api/health` · `GET /api/stats/dashboard` · `GET /api/stats/analytics?days=7` ·
`POST /api/vehicles/detections` · `POST/GET /api/violations` (search/type/status/page filters) ·
`GET/PATCH/DELETE /api/violations/:id` · `GET /api/signal`, `POST /api/signal/set` ·
`GET/PUT /api/settings` · `GET /api/arduino/status`, `POST /api/arduino/command` ·
`POST /api/ai/detect`, `POST /api/ai/ocr` (proxies to FastAPI) · evidence files at `/uploads/...`

Socket.IO events: `vehicle:detection`, `violation:new`, `violation:updated`,
`signal:change`, `arduino:status`, `settings:updated`.

## Verified in this environment
- AI: `tests/test_tracker.py` passes; live `/detect` on a real bus photo returned
  `bus` at 0.87 confidence (YOLOv8n on CPU).
- Backend/frontend: install, `/api/health`, violation create/list/search/stats, and
  `npm run build` — see the session log for exact outputs. MongoDB persistence is
  optional/off by default (in-memory verified); Arduino serial was exercised only
  if a board is present, otherwise the honest not-connected path was verified.
