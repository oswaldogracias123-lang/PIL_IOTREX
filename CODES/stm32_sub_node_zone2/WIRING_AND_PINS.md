# STM32 Sub-Main Node — Zone 2 (Saved Wiring, Pins & Flash Guide)

- **Zone ID:** `2` (`"zone":2`)
- **Target MCU:** STM32F103 (`0x0412` Low-density 32KB Flash / 10KB RAM, or Medium-density 64KB/20KB)
- **External Resistors:** None (all sensors powered from **3.3V**; DHT11 uses internal pull-up)
- **Baud Rate:** `115200` 8N1 (JSON output every `2000 ms`)

## Exact GPIO Pinout (USB Facing UP)

### Right Side (20 pins)
| Sensor | Sensor Pin | STM32 Pin | Mode |
| :--- | :--- | :--- | :--- |
| **Capacitive Soil Moisture v0.2** | `AO` | **`PA0`** | Analog (`ADC1_IN0`, 12-bit `0–4095`) |
| **MQ135** (Air Quality) | `AO` | **`PA1`** | Analog (`ADC1_IN1`, 12-bit `0–4095`) |
| **MQ2** (Smoke / Gas) | `AO` | **`PA2`** | Analog (`ADC1_IN2`, 12-bit `0–4095`) |
| **Status LED** | *(onboard)* | **`PC13`** | Digital `OUTPUT` (active-LOW blink) |
| **Power / Ground** | `VCC` / `GND` | **`3.3V`** / **`G`** | 3.3V sensor rail |

### Left Side (20 pins)
| Sensor / Link | Pin | STM32 Pin | Mode |
| :--- | :--- | :--- | :--- |
| **DHT11** (Temp & Humidity) | `DATA` | **`PB12`** | Digital 1-Wire (internal pull-up) |
| **UART TX** | `TX` | **`PA9`** | `USART1_TX` (`115200` baud) |
| **UART RX** | `RX` | **`PA10`** | `USART1_RX` (`115200` baud) |

## Flashing (via ESP32-S3 or FT232RL)
- **Flash Mode:** `BOOT0 = 1` (right), `BOOT1 = 0` (left), tap **`RESRT`** once.
- **Run Mode:** `BOOT0 = 0` (left), `BOOT1 = 0` (left), tap **`RESRT`** once.

### Commands
```bash
cd CODES/stm32_sub_node_zone2
make
make flash-uart PORT=/dev/cu.usbmodem5B5E0651141
```

### Expected JSON Output (`115200` baud)
```json
{"node":"sub","zone":2,"soil_raw":2140,"soil_pct":61,"temp_c":27.0,"humidity_pct":65.0,"mq135_raw":418,"mq2_raw":362,"dht_ok":true}
```
