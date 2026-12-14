# Demo videos (tested against this system's YOLO + tracker)

## ★ Use this one: `cars-road-slow.mp4`
- Source: https://www.youtube.com/watch?v=Y1jTEyb3wiI ("Cars Moving On Road Stock Footage", 24s), slowed to 48s
- Verified locally: ~6.5 vehicle detections/frame; simulated browser pipeline (0.45s sampling, signal RED)
  gives **8 stop-line crossings per loop at stop-line = 50%** (4 at 62%, 6 at 75%)
- App settings for the demo: **Stop-line 50%**, confidence 45%, **Force RED** (hold), Loop video ON
  (Settings are already preset to stop-line 50% in the running backend)

## Third option: `bolivia-slow.mp4`
- Source: https://www.youtube.com/watch?v=PcPiFmXMsG8 (30s → 60s slowed), busy intersection timelapse
- Verified: 2.2 detections/frame; **4 crossings/loop at stop-line 62%** (2 at 50%)

## Backup: `signal-timelapse-slow.mp4`
- Source: https://www.youtube.com/watch?v=cDnmwNkZQTg (22s → 44s slowed)
- ~3 crossings/loop at stop-line 75%

## Rejected after testing (don't use)
| Video | Why |
|---|---|
| Red-light camera clip (`slvWyVWb5C4`) | Dashcam/moving camera, sideways motion |
| Perfect Urban Crossroads top-down (`kG4PNPGvrT0`, 4K) | Cars too small — 0.1 detections/frame |
| Bolivia intersection timelapse (`PcPiFmXMsG8`) | Mostly horizontal motion — 1 crossing/30s |
| Traffic signal scene (`dqwuR9b-QHw`) | 0 down-crossings at any line position |

## Live replay results (hardware test, `backend/tests/replay_video.py`)
Each video was replayed through YOLO + tracker → backend → Arduino with the signal held
GREEN for the first half, then RED — so green blinks = safe crossings, red blinks = violations:

| Video | Stop-line | 🟢 Green blinks | 🔴 Red blinks / violations saved |
|---|---|---|---|
| `cars-road-slow.mp4` (48s) | 50% | 2 | **7** |
| `bolivia-slow.mp4` (60s) | 62% | 2 | **2** |
| `signal-timelapse-slow.mp4` (44s) | 75% | 3 | 0 (its crossings fell in the green half) |

Replay any of them with e.g.:
`python backend/tests/replay_video.py demo-videos/cars-road-slow.mp4 --stop-line 50 --split-sec 24`

Rule of thumb for this tracker: fixed elevated/oblique camera, **large** vehicles,
approach lane moving top→bottom of frame. Top-down drone and dashcam footage don't work.
Videos are git-ignored (large); re-download from the source links above if needed.
