/*
 * IOTREX — Bare-Metal STM32F103 Sub-Main Node Firmware (Zero Arduino IDE)
 * Target : STM32F10xxx Low/Medium-density (verified on 0x0412, 32KB Flash / 10KB RAM)
 * Clock  : Default 8 MHz HSI (SysTick 1 us = 8 ticks)
 *
 * Exact Pinout (USB facing UP, all sensors 3.3V, zero external resistors):
 *   RIGHT SIDE:
 *     PA0   <- Capacitive Soil Moisture v0.2 (AO)   [ADC1_IN0]
 *     PA1   <- MQ135 Air Quality Sensor (AO)        [ADC1_IN1]
 *     PA2   <- MQ2 Smoke / Gas Sensor (AO)          [ADC1_IN2]
 *     PC13  -> Onboard Status LED (active-LOW)
 *
 *   LEFT SIDE:
 *     PB12  <> DHT11 Temp & Humidity (DATA)         [1-Wire, internal pull-up]
 *     PA9   -> USART1 TX (115200 8N1 JSON output)
 *     PA10  <- USART1 RX
 */

#include <stdint.h>

/* ===================== NODE CONFIG ===================== */
#define ZONE_ID            1
#define READ_INTERVAL_MS   2000UL
#define ADC_SAMPLES        16

/* Calibration for Capacitive Soil Moisture v0.2 (12-bit: 0..4095) */
#define SOIL_DRY_RAW       3200
#define SOIL_WET_RAW       1450

/* ===================== REGISTER DEFINITIONS ===================== */
/* SysTick (24-bit down-counter @ 8 MHz -> 8 ticks/us) */
#define SYST_CSR           (*(volatile uint32_t *)0xE000E010UL)
#define SYST_RVR           (*(volatile uint32_t *)0xE000E014UL)
#define SYST_CVR           (*(volatile uint32_t *)0xE000E018UL)

/* RCC */
#define RCC_BASE           0x40021000UL
#define RCC_APB2ENR        (*(volatile uint32_t *)(RCC_BASE + 0x18UL))
#define RCC_IOPAEN         (1UL << 2)
#define RCC_IOPBEN         (1UL << 3)
#define RCC_IOPCEN         (1UL << 4)
#define RCC_ADC1EN         (1UL << 9)
#define RCC_USART1EN       (1UL << 14)

/* GPIOA (PA0-PA2 ADC, PA9 TX, PA10 RX) */
#define GPIOA_BASE         0x40010800UL
#define GPIOA_CRL          (*(volatile uint32_t *)(GPIOA_BASE + 0x00UL))
#define GPIOA_CRH          (*(volatile uint32_t *)(GPIOA_BASE + 0x04UL))

/* GPIOB (PB2 LED, PB12 DHT11) */
#define GPIOB_BASE         0x40010C00UL
#define GPIOB_CRL          (*(volatile uint32_t *)(GPIOB_BASE + 0x00UL))
#define GPIOB_CRH          (*(volatile uint32_t *)(GPIOB_BASE + 0x04UL))
#define GPIOB_IDR          (*(volatile uint32_t *)(GPIOB_BASE + 0x08UL))
#define GPIOB_BSRR         (*(volatile uint32_t *)(GPIOB_BASE + 0x10UL))
#define GPIOB_BRR          (*(volatile uint32_t *)(GPIOB_BASE + 0x14UL))

/* GPIOC (PC13 LED) */
#define GPIOC_BASE         0x40011000UL
#define GPIOC_CRH          (*(volatile uint32_t *)(GPIOC_BASE + 0x04UL))
#define GPIOC_BSRR         (*(volatile uint32_t *)(GPIOC_BASE + 0x10UL))
#define GPIOC_BRR          (*(volatile uint32_t *)(GPIOC_BASE + 0x14UL))

/* USART1 */
#define USART1_BASE        0x40013800UL
#define USART1_SR          (*(volatile uint32_t *)(USART1_BASE + 0x00UL))
#define USART1_DR          (*(volatile uint32_t *)(USART1_BASE + 0x04UL))
#define USART1_BRR         (*(volatile uint32_t *)(USART1_BASE + 0x08UL))
#define USART1_CR1         (*(volatile uint32_t *)(USART1_BASE + 0x0CUL))
#define USART_SR_TXE       (1UL << 7)
#define USART_CR1_RE       (1UL << 2)
#define USART_CR1_TE       (1UL << 3)
#define USART_CR1_UE       (1UL << 13)

/* ADC1 */
#define ADC1_BASE          0x40012400UL
#define ADC1_SR            (*(volatile uint32_t *)(ADC1_BASE + 0x00UL))
#define ADC1_CR2           (*(volatile uint32_t *)(ADC1_BASE + 0x08UL))
#define ADC1_SMPR2         (*(volatile uint32_t *)(ADC1_BASE + 0x10UL))
#define ADC1_SQR1          (*(volatile uint32_t *)(ADC1_BASE + 0x2CUL))
#define ADC1_SQR3          (*(volatile uint32_t *)(ADC1_BASE + 0x34UL))
#define ADC1_DR            (*(volatile uint32_t *)(ADC1_BASE + 0x4CUL))

#define ADC_SR_EOC         (1UL << 1)
#define ADC_CR2_ADON       (1UL << 0)
#define ADC_CR2_CAL        (1UL << 2)
#define ADC_CR2_RSTCAL     (1UL << 3)

/* ===================== SYSTICK MICROSECOND TIMER ===================== */
static void timer_init(void) {
  SYST_RVR = 0x00FFFFFFUL;
  SYST_CVR = 0;
  SYST_CSR = 0x05UL; /* Enable + 8 MHz processor clock */
}

static inline uint32_t ticks_now(void) {
  return SYST_CVR & 0x00FFFFFFUL;
}

static inline uint32_t elapsed_us(uint32_t start_ticks) {
  uint32_t diff = (start_ticks - ticks_now()) & 0x00FFFFFFUL;
  return diff >> 3; /* / 8 for 8 MHz HSI */
}

static void delay_us(uint32_t us) {
  while (us > 1000000UL) {
    uint32_t s = ticks_now();
    while (elapsed_us(s) < 1000000UL) {}
    us -= 1000000UL;
  }
  uint32_t s = ticks_now();
  while (elapsed_us(s) < us) {}
}

static void delay_ms(uint32_t ms) {
  while (ms--) {
    delay_us(1000UL);
  }
}

/* ===================== USART1 (115200 8N1) ===================== */
static void uart1_init(void) {
  /* PA9 (TX): AF Push-Pull 2 MHz (0xA); PA10 (RX): Floating input (0x4) */
  GPIOA_CRH &= ~((0xFUL << 4) | (0xFUL << 8));
  GPIOA_CRH |=  ((0xAUL << 4) | (0x4UL << 8));

  /* 8,000,000 / 115,200 = 69.44 -> 0x45 */
  USART1_BRR = 0x45UL;
  USART1_CR1 = USART_CR1_UE | USART_CR1_TE | USART_CR1_RE;
}

static void uart1_putc(char c) {
  while (!(USART1_SR & USART_SR_TXE)) {}
  USART1_DR = (uint8_t)c;
}

static void uart1_puts(const char *s) {
  while (*s) {
    uart1_putc(*s++);
  }
}

static void uart1_put_int(int32_t n) {
  char buf[12];
  int i = 0;
  if (n < 0) {
    uart1_putc('-');
    n = -n;
  }
  if (n == 0) {
    uart1_putc('0');
    return;
  }
  while (n > 0) {
    buf[i++] = (char)('0' + (n % 10));
    n /= 10;
  }
  while (i--) {
    uart1_putc(buf[i]);
  }
}

/* ===================== ADC1 (PA0, PA1, PA2) ===================== */
static void adc1_init(void) {
  /* PA0, PA1, PA2 -> Analog input (MODE=00, CNF=00 -> 0x0) */
  GPIOA_CRL &= ~(0xFFFUL);

  /* Max sample time (239.5 cycles) on channels 0, 1, 2 for clean readings */
  ADC1_SMPR2 |= (7UL << 0) | (7UL << 3) | (7UL << 6);

  /* Power on ADC1 */
  ADC1_CR2 = ADC_CR2_ADON;
  delay_ms(2);

  /* Calibrate ADC1 */
  ADC1_CR2 |= ADC_CR2_RSTCAL;
  while (ADC1_CR2 & ADC_CR2_RSTCAL) {}
  ADC1_CR2 |= ADC_CR2_CAL;
  while (ADC1_CR2 & ADC_CR2_CAL) {}
}

static uint16_t adc1_read_channel(uint8_t ch) {
  ADC1_SQR1 = 0;
  ADC1_SQR3 = (uint32_t)(ch & 0x1FU);
  ADC1_SR   = 0;
  ADC1_CR2 |= ADC_CR2_ADON; /* Second write starts single conversion */
  while (!(ADC1_SR & ADC_SR_EOC)) {}
  return (uint16_t)(ADC1_DR & 0x0FFFU);
}

static uint16_t adc1_read_avg(uint8_t ch) {
  uint32_t sum = 0;
  for (uint8_t i = 0; i < ADC_SAMPLES; i++) {
    sum += adc1_read_channel(ch);
    delay_us(150);
  }
  return (uint16_t)(sum / ADC_SAMPLES);
}

static int32_t map_soil_pct(uint16_t raw) {
  int32_t num = ((int32_t)SOIL_DRY_RAW - (int32_t)raw) * 100;
  int32_t den = (int32_t)SOIL_DRY_RAW - (int32_t)SOIL_WET_RAW;
  if (den == 0) return 0;
  int32_t pct = num / den;
  if (pct < 0) pct = 0;
  if (pct > 100) pct = 100;
  return pct;
}

/* ===================== DHT11 ON PB12 ===================== */
static inline void dht_mode_output_od(void) {
  /* PB12 is CRH bits [19:16]: Output Open-Drain 2 MHz -> MODE=10, CNF=01 (0x6) */
  GPIOB_CRH &= ~(0xFUL << 16);
  GPIOB_CRH |=  (0x6UL << 16);
}

static inline void dht_mode_input_pullup(void) {
  /* PB12: Input with pull-up -> MODE=00, CNF=10 (0x8), ODR bit 12 = 1 */
  GPIOB_CRH &= ~(0xFUL << 16);
  GPIOB_CRH |=  (0x8UL << 16);
  GPIOB_BSRR =  (1UL << 12);
}

static inline uint8_t dht_read_pin(void) {
  return (GPIOB_IDR & (1UL << 12)) ? 1U : 0U;
}

static uint8_t dht_wait_state(uint8_t target, uint32_t timeout_us) {
  uint32_t s = ticks_now();
  while (dht_read_pin() != target) {
    if (elapsed_us(s) >= timeout_us) {
      return 0;
    }
  }
  return 1;
}

typedef struct {
  uint8_t ok;
  uint8_t temp_int;
  uint8_t temp_dec;
  uint8_t hum_int;
  uint8_t hum_dec;
} dht11_reading_t;

static dht11_reading_t dht11_read(void) {
  dht11_reading_t res = {0, 0, 0, 0, 0};
  uint8_t data[5] = {0, 0, 0, 0, 0};

  /* Start signal: pull PB12 LOW for 20 ms */
  dht_mode_output_od();
  GPIOB_BRR = (1UL << 12);
  delay_ms(20);

  /* Release line with internal pull-up */
  dht_mode_input_pullup();
  delay_us(30);

  /* Sensor response: LOW (~80us) -> HIGH (~80us) -> LOW */
  if (!dht_wait_state(0, 150) ||
      !dht_wait_state(1, 150) ||
      !dht_wait_state(0, 150)) {
    return res;
  }

  /* Read 40 bits */
  for (uint8_t i = 0; i < 40; i++) {
    if (!dht_wait_state(1, 120)) {
      return res;
    }
    uint32_t high_start = ticks_now();
    if (!dht_wait_state(0, 150)) {
      return res;
    }
    uint32_t high_us = elapsed_us(high_start);
    data[i >> 3] <<= 1;
    if (high_us > 45UL) {
      data[i >> 3] |= 1U;
    }
  }

  uint8_t sum = (uint8_t)(data[0] + data[1] + data[2] + data[3]);
  if (sum != data[4]) {
    return res;
  }

  res.ok       = 1;
  res.hum_int  = data[0];
  res.hum_dec  = data[1];
  res.temp_int = data[2];
  res.temp_dec = data[3];
  return res;
}

/* ===================== MAIN ===================== */
int main(void) {
  /* Enable GPIOA, GPIOB, GPIOC, ADC1, USART1 clocks */
  RCC_APB2ENR |= RCC_IOPAEN | RCC_IOPBEN | RCC_IOPCEN | RCC_ADC1EN | RCC_USART1EN;

  timer_init();
  uart1_init();
  adc1_init();

  /* Status LEDs: PC13 (active-LOW) & PB2 (active-HIGH) */
  GPIOC_CRH &= ~(0xFUL << 20);
  GPIOC_CRH |=  (0x2UL << 20);
  GPIOB_CRL &= ~(0xFUL << 8);
  GPIOB_CRL |=  (0x2UL << 8);

  /* Idle PB12 with pull-up */
  dht_mode_input_pullup();

  /* LED OFF initially */
  GPIOC_BSRR = (1UL << 13);
  GPIOB_BRR  = (1UL << 2);

  /* Boot banner */
  uart1_puts("{\"status\":\"boot\",\"node\":\"sub\",\"zone\":");
  uart1_put_int(ZONE_ID);
  uart1_puts(",\"mcu\":\"STM32F103\"}\r\n");

  /* Give DHT11 ~1s after power-on */
  delay_ms(1000);

  while (1) {
    /* LED ON while sampling */
    GPIOC_BRR  = (1UL << 13);
    GPIOB_BSRR = (1UL << 2);

    uint16_t soil_raw  = adc1_read_avg(0); /* PA0 */
    int32_t  soil_pct  = map_soil_pct(soil_raw);
    uint16_t mq135_raw = adc1_read_avg(1); /* PA1 */
    uint16_t mq2_raw   = adc1_read_avg(2); /* PA2 */
    dht11_reading_t dht = dht11_read();    /* PB12 */

    uart1_puts("{\"node\":\"sub\",\"zone\":");
    uart1_put_int(ZONE_ID);
    uart1_puts(",\"soil_raw\":");
    uart1_put_int(soil_raw);
    uart1_puts(",\"soil_pct\":");
    uart1_put_int(soil_pct);
    uart1_puts(",\"temp_c\":");
    if (dht.ok) {
      uart1_put_int(dht.temp_int);
      uart1_putc('.');
      uart1_put_int(dht.temp_dec);
    } else {
      uart1_puts("null");
    }
    uart1_puts(",\"humidity_pct\":");
    if (dht.ok) {
      uart1_put_int(dht.hum_int);
      uart1_putc('.');
      uart1_put_int(dht.hum_dec);
    } else {
      uart1_puts("null");
    }
    uart1_puts(",\"mq135_raw\":");
    uart1_put_int(mq135_raw);
    uart1_puts(",\"mq2_raw\":");
    uart1_put_int(mq2_raw);
    uart1_puts(",\"dht_ok\":");
    uart1_puts(dht.ok ? "true" : "false");
    uart1_puts("}\r\n");

    /* LED OFF until next cycle */
    GPIOC_BSRR = (1UL << 13);
    GPIOB_BRR  = (1UL << 2);

    delay_ms(READ_INTERVAL_MS);
  }
}
