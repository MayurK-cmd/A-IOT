"""Replay a video through the real pipeline (YOLO + tracker -> backend -> Arduino LEDs).

Mirrors the browser Live Monitoring flow without needing a camera:
frames are sampled every 0.45s of video time, detections post to the backend,
safe crossings (GREEN) blink the green LED, violations (RED) blink red + buzzer
and are saved with evidence. First half of the video runs GREEN, second half RED.

Usage:
  python tests/replay_video.py ..\\demo-videos\\cars-road-slow.mp4 --stop-line 50 --split-sec 24
"""
import argparse
import os
import sys
import time

import cv2
import requests

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "ai-service"))
import detector  # noqa: E402
from tracker import CrossingTracker  # noqa: E402

API = "http://127.0.0.1:5000/api"


def set_signal(state, mode):
    r = requests.post(f"{API}/signal/set", json={"state": state, "mode": mode}, timeout=10)
    print(f"[signal] -> {r.json()}", flush=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("video")
    ap.add_argument("--stop-line", type=float, default=50.0)
    ap.add_argument("--split-sec", type=float, default=None, help="video second to switch GREEN->RED (default: half)")
    ap.add_argument("--confidence", type=float, default=0.45)
    args = ap.parse_args()

    cap = cv2.VideoCapture(args.video)
    if not cap.isOpened():
        print(f"Cannot open video: {args.video}")
        return 1
    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    duration = total_frames / fps
    split = args.split_sec if args.split_sec is not None else duration / 2
    print(f"=== {os.path.basename(args.video)}  {duration:.0f}s  stop-line={args.stop_line}%  GREEN until {split:.0f}s, then RED ===", flush=True)

    tracker = CrossingTracker(stop_line_y=1)  # adjusted per-frame below (resized coords)
    step = max(1, int(fps * 0.45))
    signal_state = "GREEN"
    set_signal("GREEN", "manual")

    green_count = red_count = 0
    start_real = time.time()
    idx = 0
    try:
        while True:
            ok, frame = cap.read()
            if not ok:
                break
            if idx % step != 0:
                idx += 1
                continue
            video_t = idx / fps
            idx += 1

            if signal_state == "GREEN" and video_t >= split:
                signal_state = "RED"
                set_signal("RED", "manual")
                print(f"--- t={video_t:.0f}s: switching to RED (violations from here) ---", flush=True)

            # Mirror the browser: downscale to max width 960.
            scale = min(1.0, 960 / frame.shape[1])
            small = cv2.resize(frame, (round(frame.shape[1] * scale), round(frame.shape[0] * scale))) if scale < 1 else frame
            try:
                detections, _ms = detector.detect(small, args.confidence)
            except Exception as exc:
                print(f"[ai] detect failed: {exc}", flush=True)
                detections = []

            requests.post(f"{API}/vehicles/detections", json={"detections": detections}, timeout=10)

            tracker.stop_line_y = small.shape[0] * args.stop_line / 100.0
            # Python tracker only emits crossings when fed RED (its violation
            # semantics); feed RED always to get every crossing, then classify
            # by the ACTUAL signal_state (mirrors the browser JS tracker).
            events = tracker.update(detections, "RED", now=video_t)
            for ev in events:
                if signal_state == "GREEN":
                    green_count += 1
                    r = requests.post(f"{API}/vehicles/crossings",
                                      json={"vehicleType": ev["label"], "confidence": ev["confidence"], "trackId": ev["trackId"]},
                                      timeout=10)
                    print(f"t={video_t:.0f}s 🟢 SAFE crossing {ev['label']} #{ev['trackId']} -> BLINK_GREEN {r.json().get('led')}", flush=True)
                else:
                    red_count += 1
                    ok_enc, buf = cv2.imencode(".jpg", small)
                    files = {"evidence": ("evidence.jpg", buf.tobytes(), "image/jpeg")}
                    data = {
                        "vehicleType": ev["label"],
                        "violationType": "RED_LIGHT_JUMPING",
                        "confidence": str(ev["confidence"]),
                        "signalState": "RED",
                        "cameraSource": f"replay:{os.path.basename(args.video)}",
                        "trackId": str(ev["trackId"]),
                    }
                    r = requests.post(f"{API}/violations", files=files, data=data, timeout=20)
                    print(f"t={video_t:.0f}s 🔴 VIOLATION {ev['label']} #{ev['trackId']} saved={r.status_code} led={r.json().get('ledBlink')}", flush=True)

            # Pace to video time (inference may lag; just proceed if behind).
            lag = (start_real + video_t) - time.time()
            if lag > 0:
                time.sleep(min(lag, 2.0))
    finally:
        cap.release()
        set_signal("GREEN", "auto")
    print(f"=== DONE {os.path.basename(args.video)}: 🟢 {green_count} safe (green blinks) · 🔴 {red_count} violations (red blinks) ===", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
