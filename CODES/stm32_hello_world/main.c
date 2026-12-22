/*
 * IOTREX — Bare-Metal STM32F103C8T6 "Hello World" Test Loop
 * No Arduino IDE, no HAL, no external libraries required.
 *
 * Behavior (using default 8 MHz internal HSI clock):
 *   - Blinks onboard LED on PC13 (active-LOW)
 *   - Prints "Hello World from STM32!" every ~1 second on USART1:
 *       PA9  (TX) -> USB-to-TTL RX (115200 baud, 8N1)
 *       PA10 (RX) <- USB-to-TTL TX
 */

#include <stdint.h>

/* RCC (Reset and Clock Control) */
#define RCC_BASE        0x40021000UL
#define RCC_APB2ENR     (*(volatile uint32_t *)(RCC_BASE + 0x18UL))
#define RCC_IOPAEN      (1UL << 2)
#define RCC_IOPCEN      (1UL << 4)
#define RCC_USART1EN    (1UL << 14)

/* GPIOA (PA9 TX, PA10 RX) */
#define GPIOA_BASE      0x40010800UL
#define GPIOA_CRH       (*(volatile uint32_t *)(GPIOA_BASE + 0x04UL))

/* GPIOB (PB2 user LED on Blue Pill Plus) */
#define GPIOB_BASE      0x40010C00UL
#define GPIOB_CRL       (*(volatile uint32_t *)(GPIOB_BASE + 0x00UL))
#define GPIOB_BSRR      (*(volatile uint32_t *)(GPIOB_BASE + 0x10UL))
#define GPIOB_BRR       (*(volatile uint32_t *)(GPIOB_BASE + 0x14UL))
#define RCC_IOPBEN      (1UL << 3)

/* GPIOC (PC13 onboard LED) */
#define GPIOC_BASE      0x40011000UL
#define GPIOC_CRH       (*(volatile uint32_t *)(GPIOC_BASE + 0x04UL))
#define GPIOC_BSRR      (*(volatile uint32_t *)(GPIOC_BASE + 0x10UL))
#define GPIOC_BRR       (*(volatile uint32_t *)(GPIOC_BASE + 0x14UL))

/* USART1 */
#define USART1_BASE     0x40013800UL
#define USART1_SR       (*(volatile uint32_t *)(USART1_BASE + 0x00UL))
#define USART1_DR       (*(volatile uint32_t *)(USART1_BASE + 0x04UL))
#define USART1_BRR      (*(volatile uint32_t *)(USART1_BASE + 0x08UL))
#define USART1_CR1      (*(volatile uint32_t *)(USART1_BASE + 0x0CUL))

#define USART_SR_TXE    (1UL << 7)
#define USART_CR1_TE    (1UL << 3)
#define USART_CR1_RE    (1UL << 2)
#define USART_CR1_UE    (1UL << 13)

/* Approximate delay at 8 MHz HSI */
static void delay_ms(volatile uint32_t ms) {
  while (ms--) {
    for (volatile uint32_t i = 0; i < 1000; i++) {
      __asm__("nop");
    }
  }
}

static void uart1_init(void) {
  /* Enable GPIOA, GPIOB, GPIOC, and USART1 clocks */
  RCC_APB2ENR |= RCC_IOPAEN | RCC_IOPBEN | RCC_IOPCEN | RCC_USART1EN;

  /* PA9 (TX): Alternate Function Push-Pull, 2 MHz -> MODE=10, CNF=10 (0xA) */
  GPIOA_CRH &= ~(0xFUL << 4);
  GPIOA_CRH |=  (0xAUL << 4);

  /* PA10 (RX): Floating input -> MODE=00, CNF=01 (0x4) */
  GPIOA_CRH &= ~(0xFUL << 8);
  GPIOA_CRH |=  (0x4UL << 8);

  /* 8,000,000 / 115,200 = 69.44 -> Mantissa 4 (0x4), Fraction 5 (0x5) -> 0x45 */
  USART1_BRR = 0x45UL;
  USART1_CR1 = USART_CR1_UE | USART_CR1_TE | USART_CR1_RE;
}

static void uart1_putc(char c) {
  while (!(USART1_SR & USART_SR_TXE)) {
  }
  USART1_DR = (uint8_t)c;
}

static void uart1_puts(const char *s) {
  while (*s) {
    uart1_putc(*s++);
  }
}

static void uart1_put_uint(uint32_t n) {
  char buf[12];
  int i = 0;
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

int main(void) {
  uart1_init();

  /* PB2: General purpose output push-pull, 2 MHz -> MODE=10, CNF=00 (0x2) */
  GPIOB_CRL &= ~(0xFUL << 8);
  GPIOB_CRL |=  (0x2UL << 8);

  /* PC13: General purpose output push-pull, 2 MHz -> MODE=10, CNF=00 (0x2) */
  GPIOC_CRH &= ~(0xFUL << 20);
  GPIOC_CRH |=  (0x2UL << 20);

  uint32_t count = 1;
  while (1) {
    GPIOC_BRR  = (1UL << 13); /* PC13 LED ON (active-LOW) */
    GPIOB_BSRR = (1UL << 2);  /* PB2 LED ON (active-HIGH) */
    uart1_puts("Hello World from STM32! #");
    uart1_put_uint(count++);
    uart1_puts("\r\n");
    delay_ms(500);

    GPIOC_BSRR = (1UL << 13); /* PC13 LED OFF */
    GPIOB_BRR  = (1UL << 2);  /* PB2 LED OFF */
    delay_ms(500);
  }
}
