/*
 * Smart Traffic Violation Detection — Arduino UNO sketch
 * -------------------------------------------------------
 * Pins (unchanged from the existing working setup):
 *   IR obstacle sensor : D8 (digital input)
 *   Red LED            : D2
 *   Green LED          : D3
 *   Buzzer             : D12
 *
 * Derived from the original sketch preserved at the repo root
 * (arduinocode.c — kept untouched). NOTE: that file contains only the IR
 * sensor + red/green LEDs and prints "OBJECT DETECTED - RED LIGHT" /
 * "NO OBJECT - GREEN LIGHT" every 300 ms. The buzzer on D12 is added here
 * per the project pin table (it was not in arduinocode.c), and the legacy
 * messages below are emitted on state change alongside the JSON telemetry.
 *
 * ORIGINAL BEHAVIOUR — PRESERVED EXACTLY:
 *   IR detects an object  -> Red LED ON, Green LED OFF, Buzzer ON
 *   IR clear              -> Green LED ON, Red LED OFF, Buzzer OFF
 *
 * WHAT WAS ADDED (separate from the behaviour above):
 *   1. USB serial telemetry at 9600 baud — every IR state change is also
 *      printed as a JSON line, e.g.  {"type":"ir","present":true}
 *      The Node.js backend reads these lines (arduinoService.js).
 *   2. Serial commands from the backend (one per line):
 *        RED_ON / RED_OFF / GREEN_ON / GREEN_OFF
 *        BUZZER_ON / BUZZER_OFF
 *        STATUS     -> replies {"type":"status","irPresent":true|false,...}
 *      A command drives only the named output. The IR auto-behaviour keeps
 *      running every loop, so a manual LED command is overridden at the
 *      next IR state change (or immediately if you hold the object in
 *      front of the sensor). This is intentional: the sensor remains the
 *      source of truth for the local rig, while the dashboard can still
 *      flash LEDs/buzzer as an alert (e.g. buzzer beep on a violation).
 *
 * IMPORTANT: the IR sensor is a hardware presence input only. It does NOT
 * by itself mean a traffic violation occurred — violations are decided by
 * the AI camera pipeline (stop-line crossing while signal is RED).
 */
const int IR_PIN = 8;
const int RED_PIN = 2;
const int GREEN_PIN = 3;
const int BUZZER_PIN = 12;

bool irPresent = false;
bool irInitialized = false;

void setOutput(int pin, bool on) { digitalWrite(pin, on ? HIGH : LOW); }

void applyIrBehaviour(bool present) {
  if (present) {
    setOutput(RED_PIN, true);
    setOutput(GREEN_PIN, false);
    setOutput(BUZZER_PIN, true);
  } else {
    setOutput(RED_PIN, false);
    setOutput(GREEN_PIN, true);
    setOutput(BUZZER_PIN, false);
  }
}

void sendStatus() {
  Serial.print("{\"type\":\"status\",\"irPresent\":");
  Serial.print(irPresent ? "true" : "false");
  Serial.print(",\"red\":");
  Serial.print(digitalRead(RED_PIN) == HIGH ? "true" : "false");
  Serial.print(",\"green\":");
  Serial.print(digitalRead(GREEN_PIN) == HIGH ? "true" : "false");
  Serial.print(",\"buzzer\":");
  Serial.print(digitalRead(BUZZER_PIN) == HIGH ? "true" : "false");
  Serial.println("}");
}

void handleCommand(const String& raw) {
  String cmd = raw;
  cmd.trim();
  cmd.toUpperCase();
  if (cmd == "RED_ON") setOutput(RED_PIN, true);
  else if (cmd == "RED_OFF") setOutput(RED_PIN, false);
  else if (cmd == "GREEN_ON") setOutput(GREEN_PIN, true);
  else if (cmd == "GREEN_OFF") setOutput(GREEN_PIN, false);
  else if (cmd == "BUZZER_ON") setOutput(BUZZER_PIN, true);
  else if (cmd == "BUZZER_OFF") setOutput(BUZZER_PIN, false);
  else if (cmd == "STATUS") sendStatus();
  // Unknown commands are ignored (no crash, no fabricated telemetry).
}

void setup() {
  pinMode(IR_PIN, INPUT);
  pinMode(RED_PIN, OUTPUT);
  pinMode(GREEN_PIN, OUTPUT);
  pinMode(BUZZER_PIN, OUTPUT);
  Serial.begin(9600);
  irPresent = (digitalRead(IR_PIN) == LOW); // most IR modules output LOW when blocked
  irInitialized = true;
  applyIrBehaviour(irPresent);
  sendStatus();
}

void loop() {
  // Serial commands from the Node.js backend.
  if (Serial.available() > 0) {
    String line = Serial.readStringUntil('\n');
    handleCommand(line);
  }

  // IR sensor: original behaviour, with telemetry on change only.
  bool nowPresent = (digitalRead(IR_PIN) == LOW);
  if (!irInitialized || nowPresent != irPresent) {
    irPresent = nowPresent;
    irInitialized = true;
    applyIrBehaviour(irPresent);
    Serial.print("{\"type\":\"ir\",\"present\":");
    Serial.print(irPresent ? "true" : "false");
    Serial.println("}");
    // Legacy messages from arduinocode.c (now on change, not every 300 ms,
    // so the serial log stays readable and the backend isn't flooded):
    Serial.println(irPresent ? "OBJECT DETECTED - RED LIGHT" : "NO OBJECT - GREEN LIGHT");
  }
  delay(20);
}
