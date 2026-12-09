import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid } from "recharts";
import { apiGet, socket } from "../api.js";
import SignalBadge from "../components/SignalBadge.jsx";

export default function Dashboard() {
  const [stats, setStats] = useState(null);
  const [recent, setRecent] = useState([]);
  const [error, setError] = useState("");

  const load = async () => {
    try {
      const [s, v] = await Promise.all([apiGet("/stats/dashboard"), apiGet("/violations", { page: 1, limit: 6 })]);
      setStats(s); setRecent(v.items); setError("");
    } catch (e) {
      setError("Backend unreachable. Start it with: cd backend && npm start (port 5000).");
    }
  };

  useEffect(() => {
    load();
    const onNew = () => load();
    socket.on("violation:new", onNew);
    socket.on("signal:change", () => apiGet("/stats/dashboard").then(setStats).catch(() => {}));
    return () => { socket.off("violation:new", onNew); };
  }, []);

  const peak = stats?.byHour?.reduce((b, x) => (x.count > (stats.byHour[b]?.count ?? -1) ? stats.byHour.indexOf(x) : b), 0) ?? 0;

  return (
    <>
      <h1>Traffic Operations Dashboard</h1>
      <p className="subtitle">Live overview of vehicle detections, red-light violations and signal state.</p>
      {error && <div className="alert-banner red">{error}</div>}

      <div className="grid stats-grid" style={{ marginBottom: 18 }}>
        <div className="card">
          <div className="stat-label">Vehicles detected</div>
          <div className="stat-value">{stats?.totalVehiclesDetected ?? "—"}</div>
          <div className="stat-sub">YOLO detections this session (backend counter)</div>
        </div>
        <div className="card">
          <div className="stat-label">Total violations</div>
          <div className="stat-value" style={{ color: "var(--red)" }}>{stats?.totalViolations ?? "—"}</div>
          <div className="stat-sub">Stop-line crossings on RED</div>
        </div>
        <div className="card">
          <div className="stat-label">Violations today</div>
          <div className="stat-value">{stats?.violationsToday ?? "—"}</div>
          <div className="stat-sub">{new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}</div>
        </div>
        <div className="card">
          <div className="stat-label">Peak violation hour</div>
          <div className="stat-value">{stats ? `${String(peak).padStart(2, "0")}:00` : "—"}</div>
          <div className="stat-sub">Most violations recorded in this hour</div>
        </div>
      </div>

      <div style={{ marginBottom: 18 }}>
        <SignalBadge signal={stats?.signal} />
      </div>

      <div className="grid two-col">
        <section className="card">
          <h2>Violations by hour of day</h2>
          {stats ? (
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={stats.byHour}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f2" />
                <XAxis dataKey="hour" tick={{ fontSize: 11 }} interval={2} />
                <YAxis allowDecimals={false} />
                <Tooltip />
                <Bar dataKey="count" fill="#1a6fd4" radius={[4, 4, 0, 0]} name="Violations" />
              </BarChart>
            </ResponsiveContainer>
          ) : <p className="empty">Loading statistics…</p>}
        </section>

        <section className="card">
          <h2>Recent violation activity</h2>
          {recent.length === 0 ? (
            <p className="empty">No violations recorded yet.<br />Start monitoring on the <Link to="/live">Live Monitoring</Link> page.</p>
          ) : (
            <>
              {recent.map((v) => (
                <div className="recent-item" key={v._id}>
                  {v.evidenceImage
                    ? <img className="thumb" src={v.evidenceImage} alt="Evidence" />
                    : <div className="thumb-empty">No image</div>}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 700, color: "var(--navy)" }}>
                      {v.vehicleNumber || "Plate not read"} <span className="pill red" style={{ marginLeft: 6 }}>RED</span>
                    </div>
                    <div className="stat-sub">{v.vehicleType} · {new Date(v.timestamp).toLocaleString()}</div>
                  </div>
                  <Link className="btn small" to={`/violations/${v._id}`}>View</Link>
                </div>
              ))}
              <div style={{ marginTop: 12 }}><Link to="/violations">View all violations →</Link></div>
            </>
          )}
        </section>
      </div>

      <div className="grid three-col" style={{ marginTop: 18 }}>
        <div className="card">
          <h2>Arduino hardware</h2>
          <p style={{ margin: 0 }}>
            {stats?.arduino?.connected
              ? <><span className="dot green" /> Connected on <span className="mono">{stats.arduino.port}</span> · IR sensor: {stats.arduino.irPresent === null ? "unknown" : stats.arduino.irPresent ? "object present" : "clear"}</>
              : <><span className="dot grey" /> Not connected — plug in the UNO over USB; the AI pipeline still runs without it.</>}
          </p>
        </div>
        <div className="card">
          <h2>How detection works</h2>
          <p style={{ margin: 0, color: "var(--muted)" }}>YOLO finds vehicles → tracker watches the virtual stop line → crossing while the signal is <strong>RED</strong> captures evidence + OCR and posts the violation. Merely appearing in frame is never a violation.</p>
        </div>
        <div className="card">
          <h2>Go live</h2>
          <p style={{ margin: "0 0 12px", color: "var(--muted)" }}>Use your webcam, phone camera (browser permission) or an uploaded road video.</p>
          <Link className="btn primary" to="/live">Open Live Monitoring</Link>
        </div>
      </div>
    </>
  );
}
