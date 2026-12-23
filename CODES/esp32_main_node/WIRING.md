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
