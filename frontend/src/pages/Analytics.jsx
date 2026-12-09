import { useEffect, useState } from "react";
import { AreaChart, Area, BarChart, Bar, PieChart, Pie, Cell, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Legend } from "recharts";
import { apiGet } from "../api.js";

const COLORS = ["#d92d20", "#1a6fd4", "#0e7c4f", "#b54708", "#6941c6"];

export default function Analytics() {
  const [days, setDays] = useState(7);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    apiGet("/stats/analytics", { days }).then((d) => { setData(d); setError(""); })
      .catch(() => setError("Could not load analytics — is the backend running?"));
  }, [days]);

  const totalPeriod = data?.daily?.reduce((s, d) => s + d.violations, 0) ?? 0;
  const peakCount = data ? Math.max(0, ...data.byHour.map((h) => h.count)) : 0;

  return (
    <>
      <h1>Analytics</h1>
      <p className="subtitle">Violation trends computed from recorded detections — no sample data.</p>
      {error && <div className="alert-banner red">{error}</div>}

      <div className="btn-row" style={{ marginBottom: 16 }}>
        {[7, 14, 30].map((d) => (
          <button key={d} className={`btn ${days === d ? "primary" : ""}`} onClick={() => setDays(d)}>Last {d} days</button>
        ))}
      </div>

      <div className="grid stats-grid" style={{ marginBottom: 18 }}>
        <div className="card"><div className="stat-label">Violations in period</div><div className="stat-value">{data ? totalPeriod : "—"}</div><div className="stat-sub">Last {days} days</div></div>
        <div className="card"><div className="stat-label">Vehicles detected (session)</div><div className="stat-value">{data?.totalVehiclesDetected ?? "—"}</div><div className="stat-sub">YOLO counter on backend</div></div>
        <div className="card"><div className="stat-label">Peak hour</div><div className="stat-value">{data ? `${String(data.peakHour).padStart(2, "0")}:00` : "—"}</div><div className="stat-sub">Most common violation period</div></div>
        <div className="card"><div className="stat-label">Worst hour volume</div><div className="stat-value">{data ? peakCount : "—"}</div><div className="stat-sub">Violations in the peak hour (all time)</div></div>
      </div>

      {data && totalPeriod === 0 && (
        <div className="alert-banner grey">No violations recorded in this period yet — run Live Monitoring with a road-facing camera or video to generate real data.</div>
      )}

      <div className="grid two-col">
        <section className="card">
          <h2>Daily violation trend</h2>
          <ResponsiveContainer width="100%" height={270}>
            <AreaChart data={data?.daily ?? []}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f2" />
              <XAxis dataKey="date" tick={{ fontSize: 11 }} />
              <YAxis allowDecimals={false} />
              <Tooltip />
              <Area type="monotone" dataKey="violations" stroke="#d92d20" fill="#d92d20" fillOpacity={0.15} name="Violations" />
            </AreaChart>
          </ResponsiveContainer>
        </section>
        <section className="card">
          <h2>By violation type</h2>
          {data?.byType?.length ? (
            <ResponsiveContainer width="100%" height={270}>
              <PieChart>
                <Pie data={data.byType} dataKey="count" nameKey="type" outerRadius={92} label={({ name, value }) => `${name.replaceAll("_", " ")}: ${value}`}>
                  {data.byType.map((d, i) => <Cell key={d.type} fill={COLORS[i % COLORS.length]} />)}
                </Pie>
                <Tooltip formatter={(value, name) => [value, String(name).replaceAll("_", " ")]} />
                <Legend formatter={(v) => String(v).replaceAll("_", " ")} />
              </PieChart>
            </ResponsiveContainer>
          ) : <p className="empty">No data yet.</p>}
        </section>
      </div>

      <section className="card" style={{ marginTop: 18 }}>
        <h2>Violations by hour of day</h2>
        <ResponsiveContainer width="100%" height={250}>
          <BarChart data={data?.byHour ?? []}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f2" />
            <XAxis dataKey="hour" tick={{ fontSize: 11 }} interval={2} />
            <YAxis allowDecimals={false} />
            <Tooltip />
            <Bar dataKey="count" fill="#1a6fd4" radius={[4, 4, 0, 0]} name="Violations" />
          </BarChart>
        </ResponsiveContainer>
      </section>
    </>
  );
}
