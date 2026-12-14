# Backend (Node + Express + Socket.IO + serialport)

```bash
cp .env.example .env   # AI_SERVICE_URL, USE_MONGODB=false (default), optional ARDUINO_PORT
npm install
npm start              # http://localhost:5000/api/health
```

- **No database needed.** Violations are kept in an in-memory store by default
  (`/api/health` reports `"storage": "memory"`; records reset on restart).
  Set `USE_MONGODB=true` and `MONGO_URI=...` in `.env` only if you want MongoDB persistence.
- Arduino: auto-detected by USB VID (2341) or set `ARDUINO_PORT=COM3`; auto-reconnects every 5s
  if the port is busy (e.g. IDE Serial Monitor open) or the board is replugged. LED semantics:
  violation → `BLINK_RED` (+buzzer), safe crossing (`POST /api/vehicles/crossings`) → `BLINK_GREEN`;
  the yellow object LED (D4) is driven locally by the IR sensor in the sketch.
- Headless demo/testing: `python tests/replay_video.py ..\\demo-videos\\cars-road-slow.mp4 --stop-line 50`
  plays a video through YOLO+tracker→backend→Arduino LEDs (see root README).
- Endpoints & socket events: see the root README.
