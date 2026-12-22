# STM32 Sub-Main Node — Exact Physical Wiring Guide

Board orientation: **USB port facing UP** (STM32F103C8T6 Blue Pill, 20 pins per side).
**No external resistors required** (all sensors run on **3.3V**).

## Pin Connections

### Left Side (20 pins)
| Pin | Connected To | Notes |
| :--- | :--- | :--- |
| **`PB12`** | **DHT11 `DATA`** | Uses internal `INPUT_PULLUP` (3-pin breakout also has built-in pull-up) |
| **`PA9`** | UART1 `TX` | Connect to USB-to-TTL `RX` (115200 baud) or wireless bridge |
| **`PA10`** | UART1 `RX` | Connect to USB-to-TTL `TX` |
| **`3.3V`** | Sensor `VCC` | Power rail for Soil v0.2, DHT11, MQ135, MQ2 |
| **`GND`** | Sensor `GND` | Common ground for all sensors |

### Right Side (20 pins)
| Pin | Connected To | Notes |
| :--- | :--- | :--- |
| **`PA0`** | **Capacitive Soil Moisture v0.2 `AO`** | `ADC1_IN0` (12-bit: 0–4095) |
| **`PA1`** | **MQ135 `AO`** | `ADC1_IN1` (Air Quality) |
| **`PA2`** | **MQ2 `AO`** | `ADC1_IN2` (Smoke / Gas) |
| **`PC13`** | Onboard Status LED | Active-LOW heartbeat blink on each read |
| **`3.3V`** / **`GND`** | Extra power/ground | Convenient for right-side sensors |

> All other pins (`PB13`–`PB15`, `PA3`–`PA8`, `PA11`–`PA15`, `PB0`–`PB11`, `PC14`–`PC15`, `VBAT`, `RES`) remain free.

## How to Flash
1. Open [stm32_sub_node.ino](file:///Users/oswaldo/Music/PIL_IOTREX/CODES/stm32_sub_node/stm32_sub_node.ino) in **Arduino IDE** (install **STM32 MCU based boards** by STMicroelectronics).
2. Set `ZONE_ID` (`1`, `2`, `3`, ...).
3. Select **Generic STM32F1 series → BluePill F103C8**.
4. Upload using **ST-Link V2** (recommended) or **USB-to-TTL** on `PA9`/`PA10` (`BOOT0 = 1` during flash, then back to `0`).
5. Open Serial Monitor at **`115200` baud** to see live JSON readings every 2 seconds.
