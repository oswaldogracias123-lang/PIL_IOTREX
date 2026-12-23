CC      := arm-none-eabi-gcc
OBJCOPY := arm-none-eabi-objcopy
SIZE    := arm-none-eabi-size

CFLAGS  := -mcpu=cortex-m3 -mthumb -O2 -Wall -Wextra -ffreestanding -nostdlib
LDFLAGS := -T linker.ld -nostdlib -Wl,--gc-sections

BUILD   := build
ELF     := $(BUILD)/firmware.elf
BIN     := $(BUILD)/firmware.bin
PORT    ?= /dev/cu.usbmodem5B5E0651141

.PHONY: all clean flash-uart

all: $(BIN)

$(BUILD):
	mkdir -p $(BUILD)

$(ELF): main.c startup.c linker.ld | $(BUILD)
	$(CC) $(CFLAGS) $(LDFLAGS) startup.c main.c -o $(ELF)
	$(SIZE) $(ELF)

$(BIN): $(ELF)
	$(OBJCOPY) -O binary $(ELF) $(BIN)

flash-uart: $(BIN)
	stm32flash -b 57600 -w $(BIN) -v -g 0x08000000 $(PORT)

clean:
	rm -rf $(BUILD)
