import { NavLink, Outlet } from "react-router-dom";
import { useEffect, useState } from "react";
import { apiGet, socket } from "../api.js";

const links = [
  { to: "/", label: "Dashboard", icon: "▦" },
  { to: "/live", label: "Live Monitoring", icon: "◎" },
  { to: "/violations", label: "Violations", icon: "⚠" },
  { to: "/analytics", label: "Analytics", icon: "📈" },
  { to: "/settings", label: "Settings", icon: "⚙" },
];

export default function Layout() {
  const [health, setHealth] = useState(null);

  useEffect(() => {
    let alive = true;
    const load = () => apiGet("/health").then((d) => alive && setHealth(d)).catch(() => alive && setHealth(null));
    load();
    const id = setInterval(load, 15000);
    const onViolation = () => load();
    socket.on("violation:new", onViolation);
    return () => { alive = false; clearInterval(id); socket.off("violation:new", onViolation); };
  }, []);

  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">🚦</div>
          <div>
            <div className="brand-name">Smart Traffic</div>
            <div className="brand-sub">AIoT Violation Detection</div>
          </div>
        </div>
        <nav>
          {links.map((l) => (
            <NavLink key={l.to} to={l.to} end={l.to === "/"} className={({ isActive }) => `nav-item ${isActive ? "active" : ""}`}>
              <span aria-hidden>{l.icon}</span> {l.label}
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-foot">
          <div>Backend: {health ? <span style={{ color: "#7ee2b8" }}>● online</span> : <span style={{ color: "#fda29b" }}>● offline</span>}</div>
          <div>Storage: {health?.storage === "mongo" ? "MongoDB" : health ? "In-memory (no Mongo)" : "—"}</div>
          <div>Arduino: {health?.arduino?.connected ? `● ${health.arduino.port}` : "○ not connected"}</div>
        </div>
      </aside>
      <main className="main">
        <Outlet />
      </main>
    </div>
  );
}
