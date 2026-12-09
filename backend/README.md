# Backend (Node + Express + Socket.IO + serialport)

```bash
cp .env.example .env   # AI_SERVICE_URL, USE_MONGODB=false (default), optional ARDUINO_PORT
npm install
npm start              # http://localhost:5000/api/health
```

- **No database needed.** Violations are kept in an in-memory store by default
  (`/api/health` reports `"storage": "memory"`; records reset on restart).
  Set `USE_MONGODB=true` and `MONGO_URI=...` in `.env` only if you want MongoDB persistence.
- Arduino: auto-detected by USB VID (2341) or set `ARDUINO_PORT=COM3`. No board → status reports not-connected, server keeps running.
- Endpoints & socket events: see the root README.
