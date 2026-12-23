CC      := arm-none-eabi-gcc
OBJCOPY := arm-none-eabi-objcopy
SIZE    := arm-none-eabi-size

CFLAGS  := -mcpu=cortex-m3 -mthumb -O2 -Wall -Wextra -ffreestanding -nostdlib
LDFLAGS := -T linker.ld -nostdlib -Wl,--gc-sections

BUILD   := build
ELF     := $(BUILD)/firmware.elf
BIN     := $(BUILD)/firmware.bin

.PHONY: all clean flash flash-uart flash-dfu

all: $(BIN)

$(BUILD):
	mkdir -p $(BUILD)

$(ELF): main.c startup.c linker.ld | $(BUILD)
	$(CC) $(CFLAGS) $(LDFLAGS) startup.c main.c -o $(ELF)
	$(SIZE) $(ELF)

$(BIN): $(ELF)
	$(OBJCOPY) -O binary $(ELF) $(BIN)

# Flash via ST-Link V2 (SWD)
flash: $(BIN)
	st-flash --reset write $(BIN) 0x08000000

# Flash via USB-to-TTL (PA9/PA10, set BOOT0=1 before running)
# Override port with: make flash-uart PORT=/dev/cu.usbserial-XXXX
PORT ?= /dev/cu.usbmodem5B5E0651141
flash-uart: $(BIN)
	stm32flash -b 57600 -w $(BIN) -v -g 0x08000000 $(PORT)

# Flash via DFU (only if STM32 has a DFU bootloader)
flash-dfu: $(BIN)
	dfu-util -a 0 -s 0x08000000:leave -D $(BIN)

clean:
	rm -rf $(BUILD)
