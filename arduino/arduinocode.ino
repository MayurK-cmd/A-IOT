/*
 * Smart Traffic Violation Detection — Arduino UNO sketch (INTEGRATED version)
 * -----------------------------------------------------------------------------
 * Pin map:
 *   IR obstacle sensor : D8  (digital input, LOW = object present)
 *   Red LED            : D2  -> VIOLATION happened
 *   Green LED          : D3  -> NO violation (safe crossing)
 *   Yellow LED (NEW)   : D4  -> OBJECT DETECTED yes/no (mirrors the IR sensor)
 *   Buzzer             : D12
 *
 * LED SEMANTICS (this integrated version):
 *   - Yellow LED : STEADY on while the IR sensor sees an object, off when clear.
 *                  Driven locally by the sensor — no backend round-trip.
 *   - Green LED  : BLINKS (3 pulses) when the AI reports a SAFE stop-line
 *                  crossing (no violation). Command: BLINK_GREEN
 *   - Red LED    : BLINKS (3 pulses) + buzzer beeps when the AI reports a
 *                  VIOLATION (stop-line crossed on RED). Command: BLINK_RED
 *   - Red/green are otherwise OFF. They no longer follow the IR sensor and
 *                  no longer show steady signal state — they are pure
 *                  violation-event indicators driven by the backend.
 *
 * The original standalone sketch is preserved untouched at the repo root
 * (arduinocode.c): there IR drives red/green directly and it prints text
 * messages every 300 ms. Upload THIS .ino for dashboard integration.
 *
 * Serial commands (9600 baud, one per line, from the Node.js backend):
 *   BLINK_RED / BLINK_GREEN          event blinks (below)
 *   RED_ON / RED_OFF                 manual steady override (Settings buttons)
 *   GREEN_ON / GREEN_OFF
 *   BUZZER_ON / BUZZER_OFF
 *   STATUS  -> {"type":"status","irPresent":..,"objectLed":..,"red":..,
 *               "green":..,"buzzer":..,"blink":true|false}
 * Telemetry on IR change: {"type":"ir","present":true|false} plus the legacy
 * lines from arduinocode.c ("OBJECT DETECTED - RED LIGHT" /
 * "NO OBJECT - GREEN LIGHT") so older logs still make sense.
 *
 * IMPORTANT: the IR sensor alone is NOT a violation — it only sets the
 * yellow object LED and reports telemetry. Violations are decided by the
 * AI camera pipeline (vehicle crosses stop line while signal is RED).
 */
const int IR_PIN = 8;
const int RED_PIN = 2;
const int GREEN_PIN = 3;
const int OBJECT_PIN = 4; // NEW yellow LED: object detected indicator
const int BUZZER_PIN = 12;

const int BLINK_PULSES = 3;
const int BLINK_ON_MS = 200;
const int BLINK_OFF_MS = 200;

bool irPresent = false;
bool irInitialized = false;

// Manual steady states (Dashboard Settings buttons). Default: all off.
bool manualRed = false;
bool manualGreen = false;
bool manualBuzzer = false;

// Non-blocking blink engine.
bool blinkActive = false;
int blinkPin = 0;
bool blinkBuzzer = false;
unsigned long blinkStart = 0;

void startBlink(int pin, bool withBuzzer) {
  blinkActive = true;
  blinkPin = pin;
  blinkBuzzer = withBuzzer;
  blinkStart = millis();
}

void updateOutputs() {
  bool red = manualRed;
  bool green = manualGreen;
  bool buzzer = manualBuzzer;

  if (blinkActive) {
    unsigned long cycle = (unsigned long)(BLINK_ON_MS + BLINK_OFF_MS);
    unsigned long elapsed = millis() - blinkStart;
    if (elapsed >= cycle * (unsigned long)BLINK_PULSES) {
      blinkActive = false; // fall through to manual states (off by default)
    } else {
      bool on = (elapsed % cycle) < (unsigned long)BLINK_ON_MS;
      red = (blinkPin == RED_PIN) ? on : false;
      green = (blinkPin == GREEN_PIN) ? on : false;
      buzzer = blinkBuzzer ? on : manualBuzzer;
    }
  }

  digitalWrite(RED_PIN, red ? HIGH : LOW);
  digitalWrite(GREEN_PIN, green ? HIGH : LOW);
  digitalWrite(BUZZER_PIN, buzzer ? HIGH : LOW);
  digitalWrite(OBJECT_PIN, irPresent ? HIGH : LOW); // yellow: object yes/no
}

void sendStatus() {
  Serial.print("{\"type\":\"status\",\"irPresent\":");
  Serial.print(irPresent ? "true" : "false");
  Serial.print(",\"objectLed\":");
  Serial.print(irPresent ? "true" : "false");
  Serial.print(",\"red\":");
  Serial.print(digitalRead(RED_PIN) == HIGH ? "true" : "false");
  Serial.print(",\"green\":");
  Serial.print(digitalRead(GREEN_PIN) == HIGH ? "true" : "false");
  Serial.print(",\"buzzer\":");
  Serial.print(digitalRead(BUZZER_PIN) == HIGH ? "true" : "false");
  Serial.print(",\"blink\":");
  Serial.print(blinkActive ? "true" : "false");
  Serial.println("}");
}

void handleCommand(const String& raw) {
  String cmd = raw;
  cmd.trim();
  cmd.toUpperCase();
  if (cmd == "BLINK_RED") startBlink(RED_PIN, true);
  else if (cmd == "BLINK_GREEN") startBlink(GREEN_PIN, false);
  else if (cmd == "RED_ON") manualRed = true;
  else if (cmd == "RED_OFF") manualRed = false;
  else if (cmd == "GREEN_ON") manualGreen = true;
  else if (cmd == "GREEN_OFF") manualGreen = false;
  else if (cmd == "BUZZER_ON") manualBuzzer = true;
  else if (cmd == "BUZZER_OFF") manualBuzzer = false;
  else if (cmd == "STATUS") sendStatus();
  // Unknown commands are ignored (no crash, no fabricated telemetry).
}

// Non-blocking serial line assembly (chunks may split mid-line).
char cmdBuf[32];
int cmdLen = 0;
void pollSerial() {
  while (Serial.available() > 0) {
    char c = (char)Serial.read();
    if (c == '\n' || c == '\r') {
      if (cmdLen > 0) {
        cmdBuf[cmdLen] = '\0';
        handleCommand(String(cmdBuf));
        cmdLen = 0;
      }
    } else if (cmdLen < 31) {
      cmdBuf[cmdLen++] = c;
    }
  }
}

void setup() {
  pinMode(IR_PIN, INPUT);
  pinMode(RED_PIN, OUTPUT);
  pinMode(GREEN_PIN, OUTPUT);
  pinMode(OBJECT_PIN, OUTPUT);
  pinMode(BUZZER_PIN, OUTPUT);
  Serial.begin(9600);
  irPresent = (digitalRead(IR_PIN) == LOW); // most IR modules output LOW when blocked
  irInitialized = true;
  updateOutputs();
  sendStatus();
}

void loop() {
  pollSerial();

  bool nowPresent = (digitalRead(IR_PIN) == LOW);
  if (!irInitialized || nowPresent != irPresent) {
    irPresent = nowPresent;
    irInitialized = true;
    Serial.print("{\"type\":\"ir\",\"present\":");
    Serial.print(irPresent ? "true" : "false");
    Serial.println("}");
    Serial.println(irPresent ? "OBJECT DETECTED - RED LIGHT" : "NO OBJECT - GREEN LIGHT");
  }

  updateOutputs(); // yellow follows irPresent; red/green follow blink/manual
  delay(10);
}
