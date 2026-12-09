"""Run:  python -m pytest tests/ -q   (or: python tests/test_tracker.py)"""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from tracker import CrossingTracker, crossed_stop_line  # noqa: E402


def det(y):
    return {"label": "car", "confidence": 0.9, "bbox": {"x": 100, "y": y, "width": 80, "height": 60}}


def test_crossing_down():
    assert crossed_stop_line(90, 110, 100)
    assert not crossed_stop_line(80, 95, 100)
    assert not crossed_stop_line(110, 130, 100)


def test_red_only_and_deduped():
    t = CrossingTracker(stop_line_y=100)
    assert t.update([det(0)], "GREEN") == []           # centre y=30
    assert t.update([det(20)], "GREEN") == []          # centre y=50
    assert t.update([det(40)], "GREEN") == []          # centre y=70, above line
    assert t.update([det(60)], "GREEN") == []          # centre y=90, above line
    events = t.update([det(80)], "RED")                # centre y=110: crosses on RED
    assert len(events) == 1 and events[0]["violationType"] == "RED_LIGHT_JUMPING"
    assert t.update([det(110)], "RED") == []           # same vehicle: no duplicate
    assert t.update([det(140)], "RED") == []


def test_green_crossing_is_not_violation():
    t = CrossingTracker(stop_line_y=100)
    t.update([det(0)], "GREEN")
    assert t.update([det(150)], "GREEN") == []


if __name__ == "__main__":
    test_crossing_down(); test_red_only_and_deduped(); test_green_crossing_is_not_violation()
    print("tracker tests passed")
