
const int IR_SENSOR = 8;
const int RED_LED = 2;
const int GREEN_LED = 3;

void setup() {
  Serial.begin(9600);

  pinMode(IR_SENSOR, INPUT);
  pinMode(RED_LED, OUTPUT);
  pinMode(GREEN_LED, OUTPUT);

  Serial.println("TRAFFIC LIGHT TEST STARTED");
}

void loop() {
  int sensorValue = digitalRead(IR_SENSOR);

  if (sensorValue == LOW) {
    // Object detected
    digitalWrite(RED_LED, HIGH);
    digitalWrite(GREEN_LED, LOW);

    Serial.println("OBJECT DETECTED - RED LIGHT");
  }
  else {
    // No object detected
    digitalWrite(RED_LED, LOW);
    digitalWrite(GREEN_LED, HIGH);

    Serial.println("NO OBJECT - GREEN LIGHT");
  }

  delay(300);
}
