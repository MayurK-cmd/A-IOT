# Smart Traffic Violation Detection using AIoT — Project Documentation

> **One-line summary:** A camera watches the road, YOLO detects vehicles, a tracker watches a
> virtual stop line — and a **violation is recorded only when a tracked vehicle crosses that
> line while the signal is RED**. Evidence is captured, the number plate is attempted via OCR,
> and everything is shown live on a web dashboard. An Arduino rig (IR sensor + 3 LEDs + buzzer)
> provides hardware feedback: **yellow = object detected (yes/no)**, **green blink = no violation**,
> **red blink + buzzer = violation happened**.

---

## 1. Problem & objectives

Manual traffic enforcement cannot watch every junction all the time, and red-light jumping is
dangerous, hard to prove after the fact, and commonly disputed. This project automates it:

1. Monitor a road from a laptop webcam, mobile camera, or an uploaded traffic video.
2. Detect vehicles with YOLO (car, motorcycle, bus, truck, bicycle).
3. Track each vehicle across frames and watch a **virtual stop line** in the camera view.
4. If (and only if) a vehicle crosses the stop line **while the signal is RED**:
   save an evidence image, attempt number-plate OCR, and store a violation record.
5. Show everything live (detections, signal, violations, Arduino state) on a dashboard.
6. Give physical feedback on an Arduino UNO: IR object LED + green/red event LEDs + buzzer.

**Explicit non-goals:** speeding, seatbelt/helmet offences, lane violations, and automatic
fine generation are out of scope. The IR sensor alone never creates a violation (see §3).

---

## 2. System architecture

```
                    ┌─────────────────────────── React dashboard (Vite, :5173) ───────────────────────────┐
                    │  Dashboard · Live Monitoring · Violations · Analytics · Settings                    │
                    └───────▲────────────────────────────────▲──────────────────────────┬─────────────────┘
                  Socket.IO │ (live events)                    │ REST (Axios)             │ frames from
                            │                                  ▼                          │ webcam / upload
                    ┌───────┴────────────────── Node + Express backend (:5000) ──────────────────────────┐
                    │  REST APIs · signal state machine · Socket.IO server · Multer evidence uploads     │
                    │  storage: in-memory by default (MongoDB optional via USE_MONGODB=true)              │
                    └───▲────────────────────────────────▲───────────────────────────────▲────────────────┘
         USB serial     │                                │ HTTP proxy                  │
       (9600 baud)      │                                ▼                               │
        Arduino UNO ────┘                        ┌─── FastAPI AI service (:8000) ───┐
        IR + LEDs + buzzer                       │  YOLOv8 vehicle detection        │
                                                 │  plate OCR (if engine installed) │
                                                 └──────────────────────────────────┘
```

### 2.1 Data flow (one violation, end to end)

1. **Capture** — Live Monitoring samples the webcam / uploaded video ~2×/second into JPEG frames.
2. **Detect** — frames go `POST /api/ai/detect` (backend proxies to FastAPI) → YOLO returns boxes.
3. **Track** — the client-side tracker (`frontend/src/tracker.js`) matches boxes frame-to-frame (IoU
   + nearest-centroid fallback) and assigns a track ID to each vehicle.
4. **Decide** — if a track's centre crosses the virtual stop line (Settings, % from top):
   - signal **GREEN** → *safe crossing*: logged, green LED blinks (`POST /api/vehicles/crossings`), **no record saved**;
   - signal **RED** → *violation*: evidence frame kept, OCR attempted on the vehicle crop, record saved
     (`POST /api/violations`), red LED blinks + buzzer (`BLINK_RED`). One record per track — no duplicates.
   - A vehicle merely appearing in frame is **never** a violation.
5. **Persist + broadcast** — the backend stores the record and emits `violation:new` over Socket.IO;
   the dashboard counters/lists/charts update with no page refresh.

---

## 3. Hardware (AIoT rig)

| Component | Pin | Role |
|---|---|---|
| IR obstacle sensor | D8 | Digital object-presence input (LOW = object present). **Telemetry only** — it cannot identify a vehicle, a plate, or a violation. |
| 🔴 Red LED | D2 | **Violation happened** — blinks 3× (+ buzzer) on a red-light crossing |
| 🟢 Green LED | D3 | **No violation** — blinks 3× on a safe (green-signal) crossing |
| 🟡 Yellow LED | D4 | **Object detected?** — steady ON iff the IR sensor sees an object |
| Buzzer | D12 | Beeps during the red blink |

Wiring notes: every LED gets its own **220Ω** series resistor (anode → resistor → pin, cathode → GND).
All GND wires may share one Arduino GND pin or a breadboard ground rail (GND pins are a common net;
LED currents are small). The yellow LED was added at D4 for exactly this object-yes/no indication.

**LED rules are event-based:** red/green are OFF when idle and blink only at a crossing instant;
the colour is decided by the signal *at that moment*. The yellow LED is independent and local
(driven directly by the sensor in the sketch, no backend round-trip).

### Arduino sketches in this repo
- **`arduinocode.c` (repo root)** — the *original* standalone sketch, preserved untouched: IR drives
  red/green directly, prints `OBJECT DETECTED - RED LIGHT` / `NO OBJECT - GREEN LIGHT` every 300 ms.
- **`arduino/arduinocode.ino`** — the *integrated* sketch to upload for dashboard integration:
  yellow object LED (D4), non-blocking `BLINK_RED`/`BLINK_GREEN` patterns (`millis()`, no `delay()`
  blocking), manual `RED_ON/OFF`, `GREEN_ON/OFF`, `BUZZER_ON/OFF`, `STATUS` JSON replies, IR telemetry
  as JSON lines plus the legacy text lines on change. Compiles to 4,938 bytes (verified with arduino-cli).

Upload procedure: stop the backend or close the IDE Serial Monitor first (either holds the COM port),
then upload; the backend auto-reconnects (5s retry) once the port is free.

---

## 4. Software modules

### 4.1 Frontend — `frontend/` (React + Vite, JavaScript, plain CSS)
Libraries: `react-router-dom`, `recharts`, `axios`, `socket.io-client`. Dev server proxies
`/api`, `/uploads`, `/socket.io` to the backend on :5000.

| Page | What it shows/does |
|---|---|
| **Dashboard** | Total vehicles detected, total + today's violations, peak violation hour, live signal badge, violations-by-hour chart, recent activity, Arduino status |
| **Live Monitoring** | Webcam (incl. device selection / mobile rear camera) or uploaded video; YOLO boxes + track IDs overlaid; virtual stop-line overlay; Force RED/GREEN; live event log; session counters |
| **Violations** | Searchable/filterable/paginated list with evidence thumbnails, plate, type, signal, confidence, status |
| **Violation detail** | Full evidence image + record; reviewer actions (Verify / Pending / Dismiss / Delete) |
| **Analytics** | Daily trend (area), by-type (pie), by-hour (bar), peak-hour summary — all from real records |
| **Settings** | Confidence threshold, stop-line position, camera source, signal mode/timings, manual signal control, Arduino status + LED blink test buttons |

Key client logic: `src/tracker.js` (IoU + centroid tracker, crossing detection with dedupe) and
`src/api.js` (detect/OCR/violation calls, Socket.IO singleton).

### 4.2 Backend — `backend/` (Node.js + Express + Socket.IO + Multer + serialport)
- **Signal service**: RED/GREEN state machine — auto cycle (configurable durations) or manual override;
  emits `signal:change`. The signal state is the single source of truth used by the AI rule.
- **Arduino service**: auto-detects the UNO (USB VID 2341) or `ARDUINO_PORT`; reads telemetry lines
  (with **line buffering** — serial chunks can split mid-line), emits `arduino:status`, sends commands,
  and **auto-reconnects every 5s** if the port is busy/lost (e.g. IDE Serial Monitor open).
- **Storage**: `src/store.js` abstracts persistence — **in-memory by default** (no database needed;
  records reset on restart, `/api/health` reports `"storage":"memory"`); set `USE_MONGODB=true` +
  `MONGO_URI` for MongoDB/Mongoose persistence. Both modes were implemented and tested.
- **AI proxy**: `/api/ai/detect` and `/api/ai/ocr` forward frames to the FastAPI service; a 502 with a
  clear message is returned (never fake detections) if the AI service is down.

### 4.3 AI service — `ai-service/` (Python + FastAPI + OpenCV + Ultralytics)
| Endpoint | Description |
|---|---|
| `GET /health` | YOLO loaded?, OCR engines available? |
| `POST /detect` | Image upload → vehicle detections (`label`, `confidence`, `bbox`); optional `sessionId` also runs the server-side reference tracker and returns crossing events |
| `POST /detect/frame` | Base64 frame variant |
| `POST /ocr`, `POST /ocr/image` | Plate OCR on a vehicle crop / whole image → `{vehicleNumber, engine}`; **`null` if no engine installed — never fabricated** |

- **Detector** (`detector.py`): YOLOv8n (downloads `yolov8n.pt` once, ~6 MB), COCO vehicle classes only
  (car, motorcycle, bus, truck, bicycle), lazy-loaded, explicit error if unavailable.
- **OCR** (`ocr.py`): crops the lower half of the vehicle box, upscales + thresholds, tries EasyOCR then
  Pytesseract if installed, sanitizes to `[A-Z0-9]{4,12}`, otherwise returns `null`.
- **Tracker** (`tracker.py`): reference implementation of the crossing logic (unit-tested); the browser
  tracker mirrors it for live overlays.

### 4.4 Database schema (Violation)
`vehicleType`, `vehicleNumber` (**nullable** — OCR may fail), `violationType`
(`RED_LIGHT_JUMPING` / `STOP_LINE_CROSSING`), `timestamp`, `evidenceImage`, `confidence`,
`signalState`, `cameraSource`, `status` (`PENDING`/`VERIFIED`/`DISMISSED`), plus `bbox`/`trackId`.

---

## 5. REST API & realtime events (backend, :5000)

- `GET /api/health` — service, storage mode, signal, Arduino, AI URL
- `GET /api/stats/dashboard` · `GET /api/stats/analytics?days=7`
- `POST /api/vehicles/detections` — detection batch (updates the vehicles counter)
- `POST /api/vehicles/crossings` — safe crossing → green LED blink, no record stored
- `POST /api/violations` (multipart evidence) · `GET /api/violations?search=&type=&status=&page=&limit=`
- `GET /api/violations/:id` · `PATCH /api/violations/:id/status` · `DELETE /api/violations/:id`
  *(creation also triggers the red LED blink)*
- `GET /api/signal` · `POST /api/signal/set` · `GET/PUT /api/settings`
- `GET /api/arduino/status` · `POST /api/arduino/command` `{command: "BLINK_RED"|"BLINK_GREEN"|"STATUS"|…}`
- `GET /api/system/status` · `POST /api/ai/detect` · `POST /api/ai/ocr` · evidence at `/uploads/…`

Socket.IO (server → client): `vehicle:detection`, `vehicle:safe-crossing`, `violation:new`,
`violation:updated`, `signal:change`, `arduino:status`, `settings:updated`.

---

## 6. How to run (exact commands)

Prerequisites: Node 18+, Python 3.10+, Arduino IDE (for the sketch). **No database is required.**

```bash
# Terminal 1 — AI service
cd ai-service
pip install -r requirements.txt
uvicorn main:app --host 0.0.0.0 --port 8000

# Terminal 2 — Backend
cd backend
cp .env.example .env        # USE_MONGODB=false by default; optional ARDUINO_PORT=COM3
npm install
npm start                   # http://localhost:5000/api/health

# Terminal 3 — Frontend
cd frontend
npm install
npm run dev                 # http://localhost:5173
```

Optional MongoDB persistence: run any MongoDB (e.g. `mongodb://127.0.0.1:27017/smart-traffic`),
set `USE_MONGODB=true` + `MONGO_URI` in `backend/.env`, restart the backend.

**Stop everything:** `Ctrl+C` in each terminal.

### Demo script (2 minutes, reliable)
1. Wire the rig (§3), upload `arduino/arduinocode.ino`, keep the IDE Serial Monitor **closed**.
2. Start the 3 services. Open http://localhost:5173 — sidebar should show `Arduino: ● COMx`.
3. Wave at the IR sensor → 🟡 yellow LED ON, Settings page shows *Object present*.
4. **Live Monitoring → Upload video** → `demo-videos/cars-road-slow.mp4`, loop ON (stop-line preset 50%).
5. **Force GREEN** → each crossing: 🟢 green blink, event log “safe crossing”, nothing saved.
6. **Force RED** → each crossing: 🔴 red blink + buzzer, evidence saved under **Violations** live.
   Or headless: `python backend/tests/replay_video.py ..\demo-videos\cars-road-slow.mp4 --stop-line 50 --split-sec 24`

---

## 7. Testing performed (evidence)

| Area | Result |
|---|---|
| Tracker logic | Python unit tests pass (`ai-service/tests/test_tracker.py`); JS tracker verified in Node (GREEN=safe, RED=violation once, deduped) |
| YOLO detection | Real photo → `bus @ 0.87`; 6 candidate demo videos *measured* through the pipeline (detections/frame + crossing counts) — see `demo-videos/README.md` |
| Backend APIs | Smoke test (`backend/tests/smoke_test.py`): health, signal set, violation CRUD/search/stats/analytics, settings, Arduino 503-when-absent, evidence upload + retrieval |
| Frontend | `npm run build` passes; dev server + API proxy verified |
| Arduino live hardware | Board on COM3; serial line-buffering fix; `STATUS` JSON replies (`objectLed`, `blink`); IR telemetry parsed live |
| **Full live replay** | `replay_video.py` on 3 videos (GREEN half → RED half): cars-road 🟢×2 🔴×7 · bolivia 🟢×2 🔴×2 · signal-timelapse 🟢×3 🔴×0 — LEDs blinked on the physical rig, violations saved with evidence |
| Sketch compile | arduino-cli: 4,938 bytes flash (15%), 501 bytes RAM — uploads cleanly |

---

## 8. Limitations & future work

- **OCR optional:** without EasyOCR/Tesseract installed, plates read as “Not read” (`vehicleNumber: null`).
- **In-memory by default:** violations reset on backend restart unless MongoDB is enabled.
- **Downward crossings only:** the tracker triggers on top→bottom movement; choose the camera angle accordingly.
- **Fixed horizontal stop line** (% of frame height): fine for a fixed demo camera; a real junction
  needs perspective-aware lane geometry.
- **Frame sampling** (~2 fps, CPU YOLO): fast vehicles can be missed between samples; a GPU or a
  server-side tracker (e.g. ByteTrack) + stream processing would raise recall.
- **Honesty by design:** AI down → clear error (no fake boxes); Arduino absent → “not connected”
  (pipeline still runs); the IR sensor is never presented as a violation detector.

Future scope: install/test OCR engines, persistent DB + deployment, multi-camera junctions,
lane-direction handling, speed estimation, alert/notification integration, and a proper enclosure rig.

---

## 9. Viva quick answers

- **Does the IR sensor detect violations?** No. It only reports object present/absent (yellow LED +
  dashboard telemetry). A violation needs a *tracked vehicle crossing the stop line while RED*.
- **Why is `vehicleNumber` nullable?** OCR can fail or no engine may be installed; we store `null`
  (“Not read”) instead of inventing a plate.
- **How do you avoid duplicate records for one vehicle?** The tracker marks a track as already
  reported after its first violation; later frames of the same track don't re-trigger.
- **Why didn't a vehicle trigger a violation?** Either it never crossed the stop line, it crossed
  on GREEN (safe crossing → green blink only), or it moved upward/sideways (tracker is downward-only).
- **Why no database required?** The store is in-memory by default for a zero-setup demo;
  MongoDB/Mongoose is built in behind `USE_MONGODB=true` for persistence.
- **What happens if the AI service or Arduino is down?** AI down → explicit 502/banner (no fake
  detections). Arduino down → status “not connected”, LED commands report 503, everything else runs.
- **Why YOLOv8n?** Small/fast enough for CPU demos at ~2 fps sampling; larger models/GPU are drop-in
  upgrades via the confidence/model settings.
- **How are LEDs decided?** Backend events only: safe crossing → `BLINK_GREEN`, saved violation →
  `BLINK_RED` (+buzzer). Yellow LED is local from the IR sensor. Original `arduinocode.c` behaviour
  (IR drives red/green) is preserved in that file, superseded in the integrated sketch.
