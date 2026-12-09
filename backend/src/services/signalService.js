/** Traffic-signal state machine.
 *  Modes: "auto" (RED <-> GREEN cycle on configurable durations) or "manual".
 *  Emits via injected callback whenever the state changes. */
export class SignalService {
  constructor(settings, onChange) {
    this.settings = settings;
    this.onChange = onChange;
    this.state = "GREEN";
    this.since = new Date().toISOString();
    this.timer = null;
    this.totalVehiclesDetected = 0;
    this.restart();
  }
  get status() {
    return { state: this.state, mode: this.settings.signalMode, since: this.since };
  }
  set(state, mode = null) {
    if (mode) this.settings.signalMode = mode;
    const next = String(state).toUpperCase() === "RED" ? "RED" : "GREEN";
    if (next !== this.state) {
      this.state = next;
      this.since = new Date().toISOString();
      this.onChange(this.status);
    }
    this.restart();
    return this.status;
  }
  restart() {
    clearTimeout(this.timer);
    if (this.settings.signalMode !== "auto") return;
    const seconds = this.state === "RED" ? this.settings.redDurationSec : this.settings.greenDurationSec;
    this.timer = setTimeout(
      () => this.set(this.state === "RED" ? "GREEN" : "RED"),
      Math.max(1, Number(seconds) || 8) * 1000
    );
    this.timer.unref?.();
  }
  applySettings() { this.restart(); }
}
