# ADIY R32 (ESP32) Main Node — Wiring & Flash Guide

## Pin Connections (Exact ADIY R32 Labels)

| Component | Pin | ADIY R32 Pin | Side |
| :--- | :--- | :--- | :--- |
| **Rain Sensor** | `AO` | **`IO34`** | Left (`ANALOG`) |
| **Water Pump Relay** | `IN` | **`IO26`** | Right (`DIGITAL`) |
| **Turbidity** *(optional)* | `AO` | **`IO35`** | Left (`ANALOG`) |
| **TDS** *(optional)* | `AO` | **`IO36`** | Left (`ANALOG`) |
| **pH Probe** *(optional)* | `AO` | **`IO39`** | Left (`ANALOG`) |
| **Zone 1 STM32** | `A9` (`TX`) | **`IO16`** | Right (`UART2 RX`) |
| **Zone 2 STM32** | `A9` (`TX`) | **`IO18`** | Right (`UART1 RX`) |
| **Common Ground** | `GND` / `G` | **`GND`** | Left / Right |

## Flash Command (No Arduino IDE Needed)
```bash
arduino-cli compile --fqbn esp32:esp32:esp32 CODES/esp32_main_node
arduino-cli upload -p /dev/cu.usbserial-120 --fqbn esp32:esp32:esp32 CODES/esp32_main_node
```

## Manual Pump Control
1. Run `IOTREX/supabase/migrations/010_manual_pump_control.sql` in the Supabase SQL Editor, then allow your account with the `INSERT` shown at its top.
2. Flash this firmware.
3. In the app, use **Water Pump** on the dashboard. The board checks for a new command every few seconds.

The pump always stays OFF after a restart. It stops by itself when the time is up (30 minutes at most), when the rain sensor is wet, or when the server cannot be reached for 30 seconds. After any of these, press the button again to restart it. Keep a manual switch on the pump's power supply as well.
