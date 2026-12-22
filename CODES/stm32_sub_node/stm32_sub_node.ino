/*
 * IOTREX — STM32 Sub-Main Node Firmware (Zero-Resistor 3.3V Wiring)
 * Target Board : STM32F103C8T6 ("Blue Pill") — USB connector facing UP
 * Scope        : Sub-Main Node ONLY (Zones 1-3+)
 *
 * Exact Pin Mapping (matches your board's Left / Right layout):
 *   RIGHT SIDE:
 *     PA0   <- Capacitive Soil Moisture v0.2 (AO)   [3.3V, ADC1_IN0]
 *     PA1   <- MQ135 Air Quality Sensor (AO)        [3.3V, ADC1_IN1]
 *     PA2   <- MQ2 Smoke / Gas Sensor (AO)          [3.3V, ADC1_IN2]
 *     PC13  -> Onboard Status LED (active-LOW)
 *     3.3V  -> Sensor VCC rail (Soil, MQ135, MQ2, DHT11)
 *     GND   -> Common Ground
 *
 *   LEFT SIDE:
 *     PB12  <> DHT11 Temperature & Humidity (DATA)  [3.3V, internal pull-up]
 *     PA9   -> UART1 TX (optional serial bridge / debug)
 *     PA10  <- UART1 RX (optional serial bridge / debug)
 *
 * Upload (Arduino IDE with STM32duino core):
 *   Board         : Generic STM32F1 series -> BluePill F103C8
 *   Upload method : ST-Link (SWD) or Serial (PA9/PA10, BOOT0 = 1)
 *   Baud rate     : 115200
 */

#include <Arduino.h>

// ===================== NODE CONFIGURATION =====================
#define ZONE_ID 1                // Change to 2, 3, ... for other zones
#define READ_INTERVAL_MS 2000UL  // DHT11 requires >= 1-2s between reads
#define ADC_SAMPLES 16           // Averaging count for smoother readings
#define SERIAL_BAUD 115200

// ===================== EXACT GPIO PINS =====================
// Right Side (USB facing UP)
static const uint8_t PIN_SOIL_MOISTURE = PA0;  // ADC1_IN0
static const uint8_t PIN_MQ135         = PA1;  // ADC1_IN1
static const uint8_t PIN_MQ2           = PA2;  // ADC1_IN2
static const uint8_t PIN_STATUS_LED    = PC13; // Active-LOW onboard LED

// Left Side (USB facing UP)
static const uint8_t PIN_DHT11         = PB12; // Digital 1-Wire (no external resistor)

// ===================== CALIBRATION (12-bit ADC: 0..4095) =====================
// Measure raw values from Serial JSON output:
//   - Hold soil sensor in open air -> update SOIL_DRY_RAW
//   - Put soil sensor in water     -> update SOIL_WET_RAW
static const int SOIL_DRY_RAW = 3200;
static const int SOIL_WET_RAW = 1450;

// MQ135 / MQ2 rough relative ppm scaling (calibrate against baseline clean air)
static const int MQ135_BASELINE_RAW = 400;
static const int MQ2_BASELINE_RAW   = 350;

// Use HardwareSerial on PA9 (TX) / PA10 (RX)
HardwareSerial SerialBridge(PA10, PA9);

// ===================== HELPER: AVERAGED ADC READ =====================
int readAdcAveraged(uint8_t pin, uint8_t samples = ADC_SAMPLES) {
  uint32_t sum = 0;
  for (uint8_t i = 0; i < samples; i++) {
    sum += analogRead(pin);
    delayMicroseconds(200);
  }
  return (int)(sum / samples);
}

int mapSoilMoisturePct(int raw) {
  int pct = map(raw, SOIL_DRY_RAW, SOIL_WET_RAW, 0, 100);
  return constrain(pct, 0, 100);
}

// ===================== HELPER: BUILT-IN DHT11 READER =====================
// No external DHT library required; uses STM32 internal pull-up on PB12.
static bool waitForPinState(uint8_t pin, uint8_t state, uint32_t timeoutUs) {
  uint32_t start = micros();
  while (digitalRead(pin) != state) {
    if ((micros() - start) >= timeoutUs) {
      return false;
    }
  }
  return true;
}

bool readDHT11(uint8_t pin, float &tempC, float &humidityPct) {
  uint8_t data[5] = {0, 0, 0, 0, 0};

  // Start signal: pull LOW for 20 ms
  pinMode(pin, OUTPUT);
  digitalWrite(pin, LOW);
  delay(20);

  // Release line with internal pull-up and wait for sensor response
  noInterrupts();
  pinMode(pin, INPUT_PULLUP);
  delayMicroseconds(40);

  if (!waitForPinState(pin, LOW, 120) ||
      !waitForPinState(pin, HIGH, 120) ||
      !waitForPinState(pin, LOW, 120)) {
    interrupts();
    return false;
  }

  // Read 40 bits (5 bytes)
  for (uint8_t i = 0; i < 40; i++) {
    if (!waitForPinState(pin, HIGH, 100)) {
      interrupts();
      return false;
    }
    uint32_t pulseStart = micros();
    if (!waitForPinState(pin, LOW, 120)) {
      interrupts();
      return false;
    }
    uint32_t highDuration = micros() - pulseStart;
    data[i / 8] <<= 1;
    if (highDuration > 45) {
      data[i / 8] |= 1;
    }
  }
  interrupts();

  // Verify checksum
  uint8_t checksum = (uint8_t)(data[0] + data[1] + data[2] + data[3]);
  if (checksum != data[4]) {
    return false;
  }

  humidityPct = (float)data[0] + (float)data[1] * 0.1f;
  tempC       = (float)data[2] + (float)data[3] * 0.1f;
  return true;
}

// ===================== SETUP =====================
uint32_t lastReadMs = 0;

void setup() {
  pinMode(PIN_STATUS_LED, OUTPUT);
  digitalWrite(PIN_STATUS_LED, HIGH); // Active-LOW: HIGH = OFF

  pinMode(PIN_DHT11, INPUT_PULLUP);

  // Configure 12-bit ADC resolution (0..4095)
  analogReadResolution(12);

  SerialBridge.begin(SERIAL_BAUD);
  delay(200);

  SerialBridge.print("{\"status\":\"boot\",\"node\":\"sub\",\"zone\":");
  SerialBridge.print(ZONE_ID);
  SerialBridge.println(",\"mcu\":\"STM32F103C8T6\"}");
}

// ===================== MAIN LOOP =====================
void loop() {
  uint32_t now = millis();
  if (now - lastReadMs < READ_INTERVAL_MS) {
    return;
  }
  lastReadMs = now;

  // Blink onboard LED while sampling
  digitalWrite(PIN_STATUS_LED, LOW);

  int soilRaw  = readAdcAveraged(PIN_SOIL_MOISTURE);
  int soilPct  = mapSoilMoisturePct(soilRaw);
  int mq135Raw = readAdcAveraged(PIN_MQ135);
  int mq2Raw   = readAdcAveraged(PIN_MQ2);

  float tempC = 0.0f;
  float humidityPct = 0.0f;
  bool dhtOk = readDHT11(PIN_DHT11, tempC, humidityPct);

  // Simple relative delta vs clean-air baseline (calibrate for real ppm)
  int mq135Delta = max(0, mq135Raw - MQ135_BASELINE_RAW);
  int mq2Delta   = max(0, mq2Raw - MQ2_BASELINE_RAW);

  // Emit JSON telemetry on PA9 (TX) / PA10 (RX)
  SerialBridge.print("{\"node\":\"sub\",\"zone\":");
  SerialBridge.print(ZONE_ID);
  SerialBridge.print(",\"soil_raw\":");
  SerialBridge.print(soilRaw);
  SerialBridge.print(",\"soil_pct\":");
  SerialBridge.print(soilPct);
  SerialBridge.print(",\"temp_c\":");
  if (dhtOk) SerialBridge.print(tempC, 1); else SerialBridge.print("null");
  SerialBridge.print(",\"humidity_pct\":");
  if (dhtOk) SerialBridge.print(humidityPct, 1); else SerialBridge.print("null");
  SerialBridge.print(",\"mq135_raw\":");
  SerialBridge.print(mq135Raw);
  SerialBridge.print(",\"mq135_delta\":");
  SerialBridge.print(mq135Delta);
  SerialBridge.print(",\"mq2_raw\":");
  SerialBridge.print(mq2Raw);
  SerialBridge.print(",\"mq2_delta\":");
  SerialBridge.print(mq2Delta);
  SerialBridge.print(",\"dht_ok\":");
  SerialBridge.print(dhtOk ? "true" : "false");
  SerialBridge.println("}");

  digitalWrite(PIN_STATUS_LED, HIGH);
}
