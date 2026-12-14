/** Arduino UNO over USB serial (serialport).
 *  The sketch keeps its original behaviour (IR -> red LED + buzzer;
 *  clear -> green LED) and additionally accepts line commands from here:
 *  RED_ON, RED_OFF, GREEN_ON, GREEN_OFF, BUZZER_ON, BUZZER_OFF, STATUS
 *  and emits JSON telemetry lines, e.g. {"type":"ir","present":true}.
 *  If no board is plugged in, status reports that honestly and the rest
 *  of the system keeps running. */
import { SerialPort } from "serialport";

export class ArduinoService {
  constructor(onStatus) {
    this.onStatus = onStatus;
    this.port = null;
    this.connected = false;
    this.portPath = null;
    this.lastEvent = null;
    this.irPresent = null;
    this.error = null;
    this.onStatus(this.status);
  }
  get status() {
    return {
      connected: this.connected,
      port: this.portPath,
      irPresent: this.irPresent,
      lastEvent: this.lastEvent,
      error: this.error,
    };
  }
  emit() { this.onStatus(this.status); }

  scheduleReconnect() {
    if (this.reconnectTimer || this.connected) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, 5000);
    this.reconnectTimer.unref?.();
  }

  async connect() {
    if (this.connected) return;
    try {
      const ports = await SerialPort.list();
      const forced = process.env.ARDUINO_PORT;
      const found =
        ports.find((p) => p.path === forced) ||
        ports.find((p) => p.vendorId === "2341") || // Arduino SA
        ports.find((p) => /arduino|usbserial|ch340|cp210/i.test(`${p.manufacturer} ${p.productName} ${p.friendlyName}`)) ||
        (forced ? null : null);
      if (!found) {
        this.error = forced ? `ARDUINO_PORT ${forced} not found` : "No Arduino found on USB serial ports";
        console.warn(`[arduino] ${this.error} (retrying in 5s)`);
        this.emit();
        this.scheduleReconnect();
        return;
      }
      this.port = new SerialPort({ path: found.path, baudRate: 9600, autoOpen: false });
      this.port.on("data", (chunk) => this.handleData(chunk.toString()));
      this.port.on("error", (err) => { this.error = err.message; this.connected = false; this.emit(); this.scheduleReconnect(); });
      this.port.on("close", () => { this.connected = false; this.emit(); this.scheduleReconnect(); });
      await new Promise((resolve, reject) => this.port.open((err) => (err ? reject(err) : resolve())));
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
      this.connected = true;
      this.portPath = found.path;
      this.error = null;
      console.log(`[arduino] connected on ${found.path} @9600`);
      this.emit();
      this.send("STATUS");
    } catch (err) {
      this.error = err.message;
      console.warn(`[arduino] ${err.message} (retrying in 5s — is the IDE Serial Monitor holding the port?)`);
      this.emit();
      this.scheduleReconnect();
    }
  }

  handleData(text) {
    // Serial chunks can split mid-line — buffer until a newline arrives.
    this.buffer = (this.buffer || "") + text;
    const lines = this.buffer.split(/\r?\n/);
    this.buffer = lines.pop() || "";
    for (const line of lines.map((s) => s.trim()).filter(Boolean)) {
      this.lastEvent = line;
      try {
        const msg = JSON.parse(line);
        if (msg.type === "ir") this.irPresent = Boolean(msg.present);
        if (msg.type === "status") {
          if (typeof msg.irPresent === "boolean") this.irPresent = msg.irPresent;
        }
      } catch {
        // Legacy plain-text lines from the original arduinocode.c sketch:
        if (line.includes("OBJECT DETECTED") || line === "OBJECT_DETECTED") this.irPresent = true;
        if (line.includes("NO OBJECT") || line === "OBJECT_CLEARED") this.irPresent = false;
      }
      this.emit();
    }
  }

  send(command) {
    if (!this.connected || !this.port?.writable) return { ok: false, error: "Arduino not connected" };
    const cmd = String(command).toUpperCase().replace(/\s+/g, "_");
    this.port.write(cmd + "\n");
    return { ok: true, command: cmd };
  }
}
