"""Stop-line crossing logic (pure, unit-tested).

A violation is NOT "a vehicle exists in frame". It is:
crossing of the virtual stop line while the signal is RED,
recorded once per tracked vehicle (dedupe via `violated_ids` + cooldown).
The React client mirrors this tracker for live webcam overlays; this
module is the server-side reference implementation and is exercised
by the test-suite and the /track/check-crossing endpoint.
"""
import time


def crossed_stop_line(prev_cy: float, curr_cy: float, stop_line_y: float, direction: str = "down") -> bool:
    if direction == "down":  # vehicle moving towards bottom of frame
        return prev_cy < stop_line_y <= curr_cy
    return prev_cy > stop_line_y >= curr_cy  # up


def iou(a, b) -> float:
    ax1, ay1, ax2, ay2 = a["x"], a["y"], a["x"] + a["width"], a["y"] + a["height"]
    bx1, by1, bx2, by2 = b["x"], b["y"], b["x"] + b["width"], b["y"] + b["height"]
    ix1, iy1 = max(ax1, bx1), max(ay1, by1)
    ix2, iy2 = min(ax2, bx2), min(ay2, by2)
    inter = max(0.0, ix2 - ix1) * max(0.0, iy2 - iy1)
    union = (ax2 - ax1) * (ay2 - ay1) + (bx2 - bx1) * (by2 - by1) - inter
    return inter / union if union > 0 else 0.0


class CrossingTracker:
    """Greedy IoU tracker. Emits a crossing event once per track id."""

    def __init__(self, stop_line_y: float, direction: str = "down", lost_ttl_sec: float = 3.0):
        self.stop_line_y = stop_line_y
        self.direction = direction
        self.lost_ttl_sec = lost_ttl_sec
        self.tracks = {}  # id -> {bbox,label,confidence,prev_cy,last_seen,violated}
        self._next_id = 1

    def update(self, detections, signal_state: str, now: float = None):
        now = time.time() if now is None else now
        events = []
        unmatched = set(self.tracks.keys())
        for det in detections:
            best_id, best_iou = None, 0.25
            for tid in unmatched:
                score = iou(det["bbox"], self.tracks[tid]["bbox"])
                if score > best_iou:
                    best_id, best_iou = tid, score
            cy = det["bbox"]["y"] + det["bbox"]["height"] / 2
            if best_id is None:
                tid = self._next_id
                self._next_id += 1
                self.tracks[tid] = {
                    "bbox": det["bbox"], "label": det["label"],
                    "confidence": det["confidence"], "prev_cy": cy,
                    "last_seen": now, "violated": False,
                }
                continue
            unmatched.discard(best_id)
            track = self.tracks[best_id]
            if (
                not track["violated"]
                and crossed_stop_line(track["prev_cy"], cy, self.stop_line_y, self.direction)
                and signal_state.upper() == "RED"
            ):
                track["violated"] = True
                events.append(
                    {
                        "trackId": best_id, "label": det["label"],
                        "confidence": det["confidence"], "bbox": det["bbox"],
                        "signalState": "RED", "violationType": "RED_LIGHT_JUMPING",
                    }
                )
            track.update(bbox=det["bbox"], label=det["label"],
                         confidence=det["confidence"], prev_cy=cy, last_seen=now)
        for tid in list(self.tracks):
            if now - self.tracks[tid]["last_seen"] > self.lost_ttl_sec:
                del self.tracks[tid]
        return events
