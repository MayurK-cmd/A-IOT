import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { apiGet } from "../api.js";

const TYPES = [
  ["", "All violation types"],
  ["RED_LIGHT_JUMPING", "Red-light jumping"],
  ["STOP_LINE_CROSSING", "Stop-line crossing"],
];
const STATUSES = [["", "All statuses"], ["PENDING", "Pending"], ["VERIFIED", "Verified"], ["DISMISSED", "Dismissed"]];

export default function Violations() {
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [type, setType] = useState("");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const navigate = useNavigate();
  const limit = 10;
  const pages = Math.max(1, Math.ceil(total / limit));

  useEffect(() => { const t = setTimeout(() => setDebouncedSearch(search), 350); return () => clearTimeout(t); }, [search]);
  useEffect(() => { setPage(1); }, [debouncedSearch, type, status]);

  useEffect(() => {
    apiGet("/violations", { search: debouncedSearch, type, status, page, limit })
      .then((d) => { setItems(d.items); setTotal(d.total); setError(""); })
      .catch(() => setError("Could not load violations — is the backend running?"));
  }, [debouncedSearch, type, status, page]);

  return (
    <>
      <h1>Violations</h1>
      <p className="subtitle">Every recorded stop-line crossing on RED, with evidence and OCR plate result.</p>
      {error && <div className="alert-banner red">{error}</div>}

      <div className="card" style={{ marginBottom: 18 }}>
        <div className="btn-row">
          <input className="input" style={{ flex: "1 1 220px" }} placeholder="Search plate number or vehicle type…"
            value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search violations" />
          <select className="input" value={type} onChange={(e) => setType(e.target.value)} aria-label="Filter by type">
            {TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <select className="input" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filter by status">
            {STATUSES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <span className="stat-sub">{total} record(s)</span>
        </div>
      </div>

      <section className="card" style={{ padding: 0, overflowX: "auto" }}>
        <table>
          <thead>
            <tr><th>Evidence</th><th>Plate number</th><th>Vehicle</th><th>Type</th><th>Signal</th><th>Confidence</th><th>Time</th><th>Status</th></tr>
          </thead>
          <tbody>
            {items.map((v) => (
              <tr key={v._id} className="clickable" onClick={() => navigate(`/violations/${v._id}`)}>
                <td>{v.evidenceImage ? <img className="thumb" src={v.evidenceImage} alt="Evidence" /> : <div className="thumb-empty">No image</div>}</td>
                <td style={{ fontWeight: 700, color: "var(--navy)" }}>{v.vehicleNumber || <span className="pill grey">Not read</span>}</td>
                <td style={{ textTransform: "capitalize" }}>{v.vehicleType}</td>
                <td>{v.violationType.replaceAll("_", " ")}</td>
                <td><span className={`pill ${v.signalState === "RED" ? "red" : "green"}`}>{v.signalState}</span></td>
                <td>{v.confidence != null ? `${Math.round(v.confidence * 100)}%` : "—"}</td>
                <td style={{ whiteSpace: "nowrap" }}>{new Date(v.timestamp).toLocaleString()}</td>
                <td><span className={`pill ${v.status === "VERIFIED" ? "green" : v.status === "DISMISSED" ? "grey" : "amber"}`}>{v.status}</span></td>
              </tr>
            ))}
            {items.length === 0 && (
              <tr><td colSpan={8} className="empty">No violations match. Recordings appear here live from the Live Monitoring page.</td></tr>
            )}
          </tbody>
        </table>
      </section>

      <div className="btn-row" style={{ marginTop: 14, justifyContent: "flex-end" }}>
        <button className="btn" disabled={page <= 1} onClick={() => setPage(page - 1)}>← Prev</button>
        <span className="stat-sub">Page {page} of {pages}</span>
        <button className="btn" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next →</button>
      </div>
    </>
  );
}
