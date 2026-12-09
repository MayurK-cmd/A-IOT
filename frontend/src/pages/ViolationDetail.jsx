import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { apiGet, apiPatch, apiDelete } from "../api.js";

export default function ViolationDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [v, setV] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    apiGet(`/violations/${id}`).then(setV).catch(() => setError("Violation not found (backend may be using the in-memory store after a restart)."));
  }, [id]);

  const setStatus = (status) => apiPatch(`/violations/${id}/status`, { status }).then(setV).catch((e) => setError(e.response?.data?.error || e.message));
  const remove = async () => {
    if (!window.confirm("Delete this violation record?")) return;
    await apiDelete(`/violations/${id}`).catch(() => {});
    navigate("/violations");
  };

  if (error) return <><Link to="/violations">← Back to violations</Link><div className="alert-banner red" style={{ marginTop: 12 }}>{error}</div></>;
  if (!v) return <p className="empty">Loading violation…</p>;

  return (
    <>
      <Link to="/violations">← Back to violations</Link>
      <h1 style={{ marginTop: 10 }}>Violation detail</h1>
      <p className="subtitle">{v.violationType.replaceAll("_", " ")} · {new Date(v.timestamp).toLocaleString()}</p>

      <div className="detail-grid">
        <section className="card">
          <h2>Evidence image</h2>
          {v.evidenceImage
            ? <img className="evidence-img" src={v.evidenceImage} alt="Violation evidence" />
            : <div className="empty">No evidence image was captured for this record.</div>}
        </section>
        <section className="card">
          <h2>Record</h2>
          <dl className="kv">
            <dt>Plate number</dt><dd>{v.vehicleNumber || "Not read (OCR unavailable/failed)"}</dd>
            <dt>Vehicle type</dt><dd style={{ textTransform: "capitalize" }}>{v.vehicleType}</dd>
            <dt>Violation type</dt><dd>{v.violationType.replaceAll("_", " ")}</dd>
            <dt>Signal state</dt><dd><span className={`pill ${v.signalState === "RED" ? "red" : "green"}`}>{v.signalState}</span></dd>
            <dt>Confidence</dt><dd>{v.confidence != null ? `${Math.round(v.confidence * 100)}%` : "—"}</dd>
            <dt>Camera source</dt><dd>{v.cameraSource}</dd>
            <dt>Timestamp</dt><dd>{new Date(v.timestamp).toLocaleString()}</dd>
            <dt>Status</dt><dd><span className={`pill ${v.status === "VERIFIED" ? "green" : v.status === "DISMISSED" ? "grey" : "amber"}`}>{v.status}</span></dd>
          </dl>
          <div style={{ marginTop: 20 }}>
            <div className="stat-label" style={{ marginBottom: 8 }}>Reviewer action</div>
            <div className="btn-row">
              <button className="btn success" onClick={() => setStatus("VERIFIED")}>Mark verified</button>
              <button className="btn" onClick={() => setStatus("PENDING")}>Reset to pending</button>
              <button className="btn" onClick={() => setStatus("DISMISSED")}>Dismiss</button>
              <button className="btn danger" onClick={remove}>Delete</button>
            </div>
          </div>
        </section>
      </div>
    </>
  );
}
