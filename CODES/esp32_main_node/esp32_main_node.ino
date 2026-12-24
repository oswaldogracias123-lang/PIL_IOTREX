/*
 * IOTREX — Main Node Firmware for ADIY R32 (ESP32)
 *
 * Exact ADIY R32 Pinout:
 *   LEFT SIDE (ANALOG — ADC1, works with Wi-Fi ON):
 *     IO34  <- Rain Sensor (AO)             [3.3V]
 *     IO35  <- Turbidity Sensor (AO)        [optional, 3.3V]
 *     IO36  <- TDS Sensor (AO)              [optional, 3.3V]
 *     IO39  <- pH Sensor (AO)               [optional, 3.3V]
 *
 *   RIGHT SIDE (DIGITAL):
 *     IO26  -> Water Pump Relay (IN)        [active-LOW relay by default]
 *     IO16  <- Zone 1 STM32 (A9 TX)         [UART2 RX, 115200 baud]
 *     IO18  <- Zone 2 STM32 (A9 TX)         [UART1 RX, 115200 baud]
 *
 *   POWER:
 *     3V3   -> Sensors VCC
 *     5V    -> Relay module VCC
 *     GND   -> Common ground (Sensors + Relay + Zone 1 STM32 G + Zone 2 STM32 G)
 */

#include <Arduino.h>
#include <WiFi.h>
#include <HTTPClient.h>
#include <WiFiClientSecure.h>
#include "secrets.h"

// ===================== WIFI & SUPABASE CONFIG =====================
// WIFI_SSID, WIFI_PASS, SUPABASE_URL & SUPABASE_ANON_KEY are loaded from gitignored secrets.h
// (Copy secrets.example.h -> secrets.h when setting up on a new machine.)
static const char* SUPABASE_TABLE = "iotrex_live_telemetry";
static const char* NODE_ID        = "main-node-1";

// ===================== EXACT ADIY R32 PINS =====================
static const int PIN_RAIN       = 34; // ADC1_CH6 (input-only)
static const int PIN_TURBIDITY  = 35; // ADC1_CH7 (optional)
static const int PIN_TDS        = 36; // ADC1_CH0 (optional)
static const int PIN_PH         = 39; // ADC1_CH3 (optional)
static const int PIN_PUMP_RELAY = 26; // Digital OUTPUT

// STM32 Sub-Node UART RX pins
static const int PIN_ZONE1_RX   = 16; // UART2 RX <- Zone 1 STM32 A9
static const int PIN_ZONE1_TX   = 17; // unused
static const int PIN_ZONE2_RX   = 18; // UART1 RX <- Zone 2 STM32 A9
static const int PIN_ZONE2_TX   = 19; // unused

// Relay polarity: most 5V optocoupler relay modules are active-LOW (LOW = ON)
static const bool RELAY_ACTIVE_LOW = true;

// Rain threshold (12-bit ADC: 0..4095; dry pad ~3200-4095, wet pad ~400-2200; <=50 = unplugged)
static const int RAIN_MIN_CONNECTED = 50;
static const int RAIN_WET_THRESHOLD = 2200;

// Timing
static const uint32_t REPORT_INTERVAL_MS = 3000UL;
static const uint32_t WIFI_RETRY_MS      = 20000UL;

// Pump safety. The app sends its own time limit; this one holds even if that is ever wrong.
static const uint32_t PUMP_MAX_RUN_MS    = 30UL * 60UL * 1000UL;
// Without a fresh answer from the server the app could no longer stop the pump, so it stops itself.
static const uint32_t PUMP_LINK_LOST_MS  = 30000UL;

// ===================== STATE =====================
HardwareSerial Zone1Serial(2);
HardwareSerial Zone2Serial(1);

String zone1Buf;
String zone2Buf;
String lastZone1Json = "null";
String lastZone2Json = "null";
uint32_t lastZone1Ms = 0;
uint32_t lastZone2Ms = 0;

bool pumpOn = false;
bool rainWet = false;

// Latest pump command from the app
long     pumpCmdId      = -1;    // -1 = none received since boot
bool     pumpCmdOn      = false;
uint32_t pumpCmdStartMs = 0;     // when this command arrived
uint32_t pumpCmdRunMs   = 0;     // how long it may run
uint32_t pumpCmdOkMs    = 0;     // last good answer from the server
long     pumpEndedId    = -1;    // a command that was ended here never starts the pump again
const char* pumpNote    = "";    // why the pump stopped: "rain", "timer", "link_lost"
uint32_t lastReportMs = 0;
uint32_t lastWifiTryMs = 0;
String matchedSsid = WIFI_SSID;
volatile int lastDisconnectReason = 0;

// ===================== HELPERS =====================
int readAdcAvg(int pin, int samples = 16) {
  uint32_t sum = 0;
  for (int i = 0; i < samples; i++) {
    sum += analogRead(pin);
    delayMicroseconds(150);
  }
  return (int)(sum / samples);
}

void setPump(bool on) {
  pumpOn = on;
  if (RELAY_ACTIVE_LOW) {
    digitalWrite(PIN_PUMP_RELAY, on ? LOW : HIGH);
  } else {
    digitalWrite(PIN_PUMP_RELAY, on ? HIGH : LOW);
  }
}

void pollZoneSerial(HardwareSerial& port, String& lineBuf, String& lastJson, uint32_t& lastMs) {
  while (port.available()) {
    char c = (char)port.read();
    if (c == '\r') continue;
    if (c == '\n') {
      lineBuf.trim();
      if (lineBuf.startsWith("{") && lineBuf.endsWith("}")) {
        lastJson = lineBuf;
        lastMs = millis();
      }
      lineBuf = "";
    } else if (lineBuf.length() < 320) {
      lineBuf += c;
    }
  }
}

void onWifiEvent(WiFiEvent_t event, WiFiEventInfo_t info) {
  if (event == ARDUINO_EVENT_WIFI_STA_DISCONNECTED) {
    lastDisconnectReason = info.wifi_sta_disconnected.reason;
  } else if (event == ARDUINO_EVENT_WIFI_STA_GOT_IP) {
    lastDisconnectReason = 0;
    Serial.print("{\"status\":\"wifi_connected\",\"ip\":\"");
    Serial.print(WiFi.localIP());
    Serial.print("\",\"rssi\":");
    Serial.print(WiFi.RSSI());
    Serial.println("}");
  }
}

void startWifiConnection(bool doScan) {
  WiFi.persistent(false);
  WiFi.mode(WIFI_STA);
  WiFi.disconnect(true, true);
  delay(150);

  // Critical for Uno-style R32 boards + Android 2.4 GHz hotspots:
  // 1) Moderate TX power avoids 3.3V regulator droop during WPA2 handshake
  // 2) Disable modem sleep so Android hotspot never drops association
  // 3) Allow WPA/WPA2/WPA3 mixed-mode security on ESP32 Core 3.x
  WiFi.setTxPower(WIFI_POWER_15dBm);
  WiFi.setSleep(false);
  WiFi.setMinSecurity(WIFI_AUTH_WPA_PSK);
  WiFi.setAutoReconnect(true);

  matchedSsid = WIFI_SSID;

  if (doScan) {
    int n = WiFi.scanNetworks(false, false);
    Serial.print("{\"status\":\"wifi_scan\",\"count\":");
    Serial.print(n);
    Serial.print(",\"networks\":[");
    for (int i = 0; i < n && i < 8; i++) {
      String s = WiFi.SSID(i);
      String trimmed = s;
      trimmed.trim();
      if (trimmed.equalsIgnoreCase(WIFI_SSID)) {
        matchedSsid = s; // Preserve exact SSID (even if phone added trailing space)
      }
      if (i > 0) Serial.print(",");
      Serial.print("{\"ssid\":\"");
      Serial.print(s);
      Serial.print("\",\"rssi\":");
      Serial.print(WiFi.RSSI(i));
      Serial.print(",\"ch\":");
      Serial.print(WiFi.channel(i));
      Serial.print("}");
    }
    Serial.println("]}");
    WiFi.scanDelete();
  }

  Serial.print("{\"status\":\"wifi_connecting\",\"ssid\":\"");
  Serial.print(matchedSsid);
  Serial.println("\"}");

  WiFi.begin(matchedSsid.c_str(), WIFI_PASS);

  // Wait up to 10s on initial boot so first telemetry frame already has Wi-Fi
  if (doScan) {
    uint32_t t0 = millis();
    while (WiFi.status() != WL_CONNECTED && (millis() - t0) < 10000UL) {
      delay(250);
    }
  }
}

void uploadToSupabase(const String& payloadJson) {
  if (WiFi.status() != WL_CONNECTED) return;
  if (strlen(SUPABASE_ANON_KEY) < 10) return;

  WiFiClientSecure client;
  client.setInsecure();

  HTTPClient http;
  http.setTimeout(6000);
  String endpoint = String(SUPABASE_URL) + "/rest/v1/" + SUPABASE_TABLE;
  if (!http.begin(client, endpoint)) {
    return;
  }

  http.addHeader("Content-Type", "application/json");
  http.addHeader("apikey", SUPABASE_ANON_KEY);
  http.addHeader("Authorization", String("Bearer ") + SUPABASE_ANON_KEY);
  http.addHeader("Prefer", "return=minimal");

  int code = http.POST(payloadJson);
  Serial.print("{\"supabase_http\":");
  Serial.print(code);
  if (code < 200 || code >= 300) {
    String err = http.getString();
    err.replace("\"", "'");
    err.replace("\n", " ");
    Serial.print(",\"detail\":\"");
    Serial.print(err.substring(0, 140));
    Serial.print("\"");
  }
  Serial.println("}");
  http.end();
}

// Asks the server what the pump should do. Answer: "command id|1 or 0|seconds left"
void fetchPumpCommand() {
  if (WiFi.status() != WL_CONNECTED || strlen(SUPABASE_ANON_KEY) < 10) return;

  WiFiClientSecure client;
  client.setInsecure();
  HTTPClient http;
  http.setTimeout(4000);
  String endpoint = String(SUPABASE_URL) + "/rest/v1/rpc/iotrex_pump_state?p_node=" + NODE_ID;
  if (!http.begin(client, endpoint)) return;
  http.addHeader("apikey", SUPABASE_ANON_KEY);

  int code = http.GET();
  if (code == 200) {
    String body = http.getString();
    body.replace("\"", "");
    body.trim();
    long id = 0, seconds = 0;
    int on = 0;
    if (sscanf(body.c_str(), "%ld|%d|%ld", &id, &on, &seconds) == 3) {
      uint32_t now = millis();
      pumpCmdOkMs = now;
      if (id != pumpCmdId) {
        // A command from before a restart is not carried on: the pump always stays OFF after boot.
        if (pumpCmdId == -1) pumpEndedId = id;
        pumpCmdId = id;
        pumpCmdStartMs = now;
        pumpCmdRunMs = (uint32_t)constrain(seconds, 0L, (long)(PUMP_MAX_RUN_MS / 1000UL)) * 1000UL;
        pumpNote = "";
      }
      pumpCmdOn = (on == 1);
    }
  } else {
    Serial.print("{\"pump_command_http\":");
    Serial.print(code);
    Serial.println("}");
  }
  http.end();
}

// Runs on every pass of the loop, so the pump also stops while the internet is down.
void updatePump() {
  uint32_t now = millis();
  bool want = pumpCmdOn && pumpCmdId > 0 && pumpCmdId != pumpEndedId;
  if (want) {
    const char* reason = "";
    if (rainWet) reason = "rain";
    else if (now - pumpCmdStartMs >= pumpCmdRunMs) reason = "timer";
    else if (now - pumpCmdOkMs >= PUMP_LINK_LOST_MS) reason = "link_lost";
    if (reason[0] != '\0') {
      pumpEndedId = pumpCmdId;
      pumpNote = reason;
      want = false;
    }
  }
  if (want != pumpOn) setPump(want);
}

// ===================== SETUP =====================
void setup() {
  Serial.begin(115200);
  delay(300);

  analogReadResolution(12);
  analogSetAttenuation(ADC_11db); // Full 0..3.3V range

  pinMode(PIN_PUMP_RELAY, OUTPUT);
  setPump(false); // Safe OFF on boot

  // Start UART listeners for Zone 1 & Zone 2 STM32 sub-nodes
  Zone1Serial.begin(115200, SERIAL_8N1, PIN_ZONE1_RX, PIN_ZONE1_TX);
  Zone2Serial.begin(115200, SERIAL_8N1, PIN_ZONE2_RX, PIN_ZONE2_TX);

  Serial.println("{\"status\":\"boot\",\"node\":\"main\",\"mcu\":\"ESP32-ADIY-R32\"}");

  WiFi.onEvent(onWifiEvent);
  startWifiConnection(true);
  lastWifiTryMs = millis();
}

// ===================== LOOP =====================
void loop() {
  // Continuously collect JSON lines from Zone 1 & Zone 2 STM32s
  pollZoneSerial(Zone1Serial, zone1Buf, lastZone1Json, lastZone1Ms);
  pollZoneSerial(Zone2Serial, zone2Buf, lastZone2Json, lastZone2Ms);

  updatePump();

  uint32_t now = millis();

  // Reconnect Wi-Fi cleanly if still disconnected after 20s
  if (WiFi.status() != WL_CONNECTED && (now - lastWifiTryMs >= WIFI_RETRY_MS)) {
    lastWifiTryMs = now;
    WiFi.reconnect();
  }

  if (now - lastReportMs < REPORT_INTERVAL_MS) {
    return;
  }
  lastReportMs = now;

  int rainRaw      = readAdcAvg(PIN_RAIN);
  bool rainSensorConnected = (rainRaw > RAIN_MIN_CONNECTED);
  rainWet = (rainSensorConnected && rainRaw < RAIN_WET_THRESHOLD);
  int turbidityRaw = readAdcAvg(PIN_TURBIDITY);
  int tdsRaw       = readAdcAvg(PIN_TDS);
  int phRaw        = readAdcAvg(PIN_PH);

  // Read the newest command, then apply it with the safety rules (rain, timer, lost link)
  fetchPumpCommand();
  updatePump();
  now = millis();

  // Expire stale sub-node packets after 15 seconds
  String z1 = (lastZone1Ms > 0 && (now - lastZone1Ms) < 15000UL) ? lastZone1Json : "null";
  String z2 = (lastZone2Ms > 0 && (now - lastZone2Ms) < 15000UL) ? lastZone2Json : "null";

  bool wifiOk = (WiFi.status() == WL_CONNECTED);

  String json = "{";
  json += "\"node\":\"main\",";
  json += "\"wifi_ok\":" + String(wifiOk ? "true" : "false") + ",";
  json += "\"wifi_state\":" + String((int)WiFi.status()) + ",";
  if (!wifiOk && lastDisconnectReason != 0) {
    json += "\"wifi_reason\":" + String(lastDisconnectReason) + ",";
  }
  json += "\"ip\":\"" + (wifiOk ? WiFi.localIP().toString() : String("")) + "\",";
  json += "\"rssi\":" + String(wifiOk ? WiFi.RSSI() : 0) + ",";
  json += "\"rain_raw\":" + String(rainRaw) + ",";
  json += "\"rain_detected\":" + String(rainWet ? "true" : "false") + ",";
  json += "\"pump_on\":" + String(pumpOn ? "true" : "false") + ",";
  json += "\"pump_note\":\"" + String(pumpNote) + "\",";
  json += "\"turbidity_raw\":" + String(turbidityRaw) + ",";
  json += "\"tds_raw\":" + String(tdsRaw) + ",";
  json += "\"ph_raw\":" + String(phRaw) + ",";
  json += "\"zone1\":" + z1 + ",";
  json += "\"zone2\":" + z2;
  json += "}";

  Serial.println(json);

  // Upload to Supabase SQL if connected
  if (wifiOk && strlen(SUPABASE_ANON_KEY) >= 10) {
    String dbRow = "{\"node_id\":\"" + String(NODE_ID) + "\",\"payload\":" + json + "}";
    uploadToSupabase(dbRow);
  }
}
