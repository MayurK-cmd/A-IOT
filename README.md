# Smart Traffic Violation Detection using AIoT

Detects vehicles with YOLO, watches a **virtual stop line**, and records a violation
only when a tracked vehicle crosses that line **while the signal is RED** — capturing
evidence, attempting plate OCR, and persisting the record. An Arduino UNO (IR sensor,
red/green/yellow LEDs, buzzer) is integrated over USB serial: the **yellow LED shows
IR object present yes/no**, the **green LED blinks on a safe crossing (no violation)**,
and the **red LED blinks + buzzer sounds on a violation**.

> **Honest limitations (by design — no fake results anywhere):**
> - A vehicle merely appearing in frame is **never** a violation.
> - OCR returns `null` (plate "Not read") when no OCR engine is installed — the schema allows it.
> - **MongoDB is not needed.** The backend runs on an in-memory store by default
>   (violations reset on restart; `/api/health` reports `"storage": "memory"`).
>   Set `USE_MONGODB=true` + `MONGO_URI` in `backend/.env` only if you want persistence.
> - Without an Arduino plugged in, hardware status reports "not connected"; everything else still works.
> - The tracker detects **downward** stop-line crossings (top→bottom of frame) — point the
>   camera so the approach lane moves toward the bottom of the frame (see `demo-videos/README.md`).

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

Arduino UNO ⇄ USB serial (9600 baud) ⇄ Node backend (IR telemetry in; BLINK_GREEN on safe
crossing / BLINK_RED+buzzer on violation out). Yellow object LED is driven locally by the IR sensor.
```

## Project structure

| Folder | Stack | Purpose |
|---|---|---|
| `frontend/` | React + Vite (JS), Recharts, Axios, Socket.IO client | Dashboard, Live Monitoring, Violations, Analytics, Settings |
| `backend/` | Node + Express, Socket.IO, Multer, serialport (Mongoose optional) | REST API, signal state machine, Arduino serial, evidence storage |
| `ai-service/` | Python + FastAPI, OpenCV, Ultralytics YOLO | `/health`, `/detect`, `/detect/frame`, `/ocr` |
| `arduino/` | Arduino C++ | `arduinocode.ino` = backend-integrated sketch (3-LED event semantics, see §4). The original standalone sketch is preserved untouched at the repo root as `arduinocode.c` |
| `demo-videos/` | MP4 (git-ignored) | 3 tested demo videos + results — see `demo-videos/README.md` |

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

### 4. Arduino hardware
Wiring (each LED gets its own 220Ω series resistor; all GNDs may share one GND pin/rail):

| Component | Pin | Behaviour |
|---|---|---|
| IR obstacle sensor | D8 | LOW = object present (telemetry only — never a violation by itself) |
| 🔴 Red LED | D2 | **Blinks + buzzer** when a violation happens (crossing on RED) |
| 🟢 Green LED | D3 | **Blinks** when a crossing is safe (no violation, crossing on GREEN) |
| 🟡 Yellow LED | D4 | **Steady ON** iff IR object present, OFF otherwise (object yes/no) |
| Buzzer | D12 | Beeps with the red blink |

Upload steps:
1. **Stop the backend / close the IDE Serial Monitor first** — either holds COM3 and blocks upload.
2. Open `arduino/arduinocode.ino` in the Arduino IDE → Board: *Arduino Uno*, Port: *COMx* → Upload.
   (Your original `arduinocode.c` at the repo root still works standalone exactly as before —
   in that version IR drives red/green directly; the `.ino` is the integrated one.)
3. Start the backend; `/api/health` should show `"arduino": {"connected": true, "port": "COMx"}`.
   The backend auto-reconnects every 5s if the port is busy/lost — no restart needed.
   Sketch commands: `BLINK_RED`, `BLINK_GREEN`, `RED_ON/OFF`, `GREEN_ON/OFF`, `BUZZER_ON/OFF`, `STATUS`.
   See the header comment in the sketch for full details.

## Try the full workflow
1. `http://localhost:5173/live` → **Start camera** (laptop/webcam, or a phone via the browser on the same origin over localhost/HTTPS), *or* **Upload video** — `demo-videos/cars-road-slow.mp4` is the tested best (stop-line 50%).
2. In **Settings**, set the stop-line position to sit just before the crossing in your view.
3. Force **RED** (Live page signal panel), let a vehicle cross the red dashed line → 🔴 red LED blinks + buzzer, evidence captured, OCR attempted, record appears live under **Violations** and on the **Dashboard**.
4. Crossing on **GREEN** → 🟢 green LED blinks, logged as a safe crossing — not a violation. Covering the IR sensor lights the 🟡 yellow LED independently at any time.

**Headless replay (no camera/browser needed):** `backend/tests/replay_video.py` plays a video
through the same YOLO+tracker→backend→Arduino path (first half GREEN, then RED):
```bash
cd backend
python tests/replay_video.py ..\demo-videos\cars-road-slow.mp4 --stop-line 50 --split-sec 24
```

**To shut everything down:** `Ctrl+C` in each of the three terminals (frontend, backend, AI service).

## API summary (backend, port 5000)
`GET /api/health` · `GET /api/stats/dashboard` · `GET /api/stats/analytics?days=7` ·
`POST /api/vehicles/detections` · `POST /api/vehicles/crossings` (safe crossing → green blink) ·
`POST/GET /api/violations` (search/type/status/page filters; creation triggers red blink) ·
`GET/PATCH/DELETE /api/violations/:id` · `GET /api/signal`, `POST /api/signal/set` ·
`GET/PUT /api/settings` · `GET /api/arduino/status`, `POST /api/arduino/command` ·
`POST /api/ai/detect`, `POST /api/ai/ocr` (proxies to FastAPI) · evidence files at `/uploads/...`

Socket.IO events: `vehicle:detection`, `vehicle:safe-crossing`, `violation:new`, `violation:updated`,
`signal:change`, `arduino:status`, `settings:updated`.

## Verified in this environment
- AI: `tests/test_tracker.py` passes; live `/detect` on a real bus photo returned
  `bus` at 0.87 confidence (YOLOv8n on CPU).
- Backend/frontend: install, `/api/health`, violation create/list/search/stats, and
  `npm run build` pass. MongoDB persistence is optional/off by default (in-memory verified).
- Arduino (live hardware, COM3): integrated sketch compiles with arduino-cli
  (4,938 bytes) and was uploaded + verified on the real board — `STATUS` JSON replies,
  IR telemetry parsed, yellow object LED follows the sensor. **Full live replay test**
  (`backend/tests/replay_video.py`, first half GREEN then RED):
  `cars-road-slow.mp4` → 🟢×2 + 🔴×7 violations saved with evidence ·
  `bolivia-slow.mp4` → 🟢×2 + 🔴×2 · `signal-timelapse-slow.mp4` → 🟢×3 + 🔴×0.
  See `demo-videos/README.md` for the per-video analysis.
