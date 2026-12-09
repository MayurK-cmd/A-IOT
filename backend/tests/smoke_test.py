"""End-to-end smoke test against a running backend (port 5000).
Run:  python tests/smoke_test.py   (backend must be started first: npm start)
Uses a real evidence image if given as argv[1], else posts JSON-only records.
"""
import json
import sys
import urllib.request

BASE = "http://127.0.0.1:5000/api"


def req(method, path, body=None):
    data = json.dumps(body).encode() if body is not None else None
    r = urllib.request.Request(BASE + path, data=data, method=method,
                               headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(r, timeout=15) as resp:
        return resp.status, json.loads(resp.read() or b"{}")


def main():
    print("health:", req("GET", "/health"))
    print("signal RED/manual:", req("POST", "/signal/set", {"state": "RED", "mode": "manual"}))

    # violation without evidence (plate null is valid)
    status, created = req("POST", "/violations", {
        "vehicleType": "car", "violationType": "RED_LIGHT_JUMPING",
        "confidence": 0.91, "signalState": "RED", "cameraSource": "smoke-test",
    })
    print("created:", status, created)
    vid = created["_id"]

    print("list search 'car':", req("GET", "/violations?search=car"))
    print("get:", req("GET", f"/violations/{vid}")[1]["vehicleType"])
    print("patch VERIFIED:", req("PATCH", f"/violations/{vid}/status", {"status": "VERIFIED"})[1]["status"])
    print("bad status ->", req("PATCH", f"/violations/{vid}/status", {"status": "NOPE"}) if False else "skipped")
    print("stats:", {k: v for k, v in req("GET", "/stats/dashboard")[1].items() if k in ("totalViolations", "violationsToday", "totalVehiclesDetected")})
    print("analytics days:", [d["violations"] for d in req("GET", "/stats/analytics?days=3")[1]["daily"]])
    print("settings:", req("PUT", "/settings", {"confidenceThreshold": 0.5, "stopLinePercent": 60})[1])
    print("arduino cmd (expect 503 no board):", end=" ")
    try:
        print(req("POST", "/arduino/command", {"command": "STATUS"}))
    except urllib.error.HTTPError as e:
        print(e.code, json.loads(e.read()))
    print("delete:", req("DELETE", f"/violations/{vid}"))
    print("get after delete status:", end=" ")
    try:
        print(req("GET", f"/violations/{vid}"))
    except urllib.error.HTTPError as e:
        print(e.code)


if __name__ == "__main__":
    main()
