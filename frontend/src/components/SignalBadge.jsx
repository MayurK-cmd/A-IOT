export default function SignalBadge({ signal }) {
  const isRed = signal?.state === "RED";
  return (
    <div className="signal-box">
      <div className="signal-lights" aria-label={`Signal ${signal?.state ?? "unknown"}`}>
        <span className={`signal-light ${isRed ? "on-red" : ""}`} />
        <span className={`signal-light ${!isRed && signal ? "on-green" : ""}`} />
      </div>
      <div>
        <div style={{ fontWeight: 750, color: isRed ? "var(--red)" : "var(--green)", fontSize: 18, lineHeight: 1.1 }}>
          {signal?.state ?? "—"}
        </div>
        <div className="stat-sub">
          Traffic signal · {signal?.mode === "auto" ? "auto cycle" : "manual control"}
          {signal?.since ? ` · since ${new Date(signal.since).toLocaleTimeString()}` : ""}
        </div>
      </div>
      <span className={`pill ${isRed ? "red" : "green"}`} style={{ marginLeft: "auto" }}>
        <span className={`dot ${isRed ? "red" : "green"}`} />
        {isRed ? "STOP line enforced" : "Crossing allowed"}
      </span>
    </div>
  );
}
