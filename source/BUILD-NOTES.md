# Cardputer ADV dual-boot v3: Flipper (ota_0) + Bruce (ota_1), no SD, Hydra RF, IR preloaded

## Flash layout (8 MB)
| Partition | Offset | Size | Content |
|---|---|---|---|
| nvs | 0x9000 | 20K | |
| otadata | 0xE000 | 8K | boot record (blank = boot menu) |
| phy_init | 0x10000 | 4K | |
| u2fkeys | 0x11000 | 16K | Flipper U2F key store |
| ota_0 | 0x20000 | 3136K | Flipper port (2.65 MB) + boot menu |
| ota_1 | 0x330000 | 3456K | Bruce 1.16 lean (3.30 MB) |
| storage (fat) | 0x690000 | 960K | Flipper /ext: IR databases + your remotes |
| spiffs | 0x780000 | 448K | Bruce LittleFS: /BruceIR (your 3 remotes) |
| coredump | 0x7F0000 | 64K | |

## Boot flow
Every boot and restart lands in ota_0, which shows "Boot: 1 Flipper / 2 Bruce" for 3.5 s
(tap G0 to move the highlight). Choosing Bruce sets ota_1 and restarts; Bruce points the
boot record back at ota_0 on start, so the next boot shows the menu again.

## Flipper port changes (vs Sor3nt/Flipper-Zero-ESP32-Port e6ec119)
- Boot menu on the LCD (main/boot_picker.c).
- PINGEQUA Hydra RF: 3-band antenna switch (G15 + CC1101 IOCFG2) and MISO release (IOCFG1=0x2E).
- No-SD storage: furi_hal_sd_internal.c backs /ext with the "storage" FAT partition.
  Zero heap: no wear-levelling (wl_mount OOM'd on this PSRAM-less chip); 4 KB FatFs
  sector = 4 KB flash erase block.
- RAM: dropped the WiFi suite (wlan) and Streaming apps on this board (~130 KB static
  .bss); FatFs tiny mode; Bluedroid env on heap. Free internal RAM at storage mount went
  from 544 B to 133 KB (measured).
- Removed ota_updater on this board: it installs into the other OTA slot (= Bruce).
- Fixed: BOARD_POWER_SKIP_I2C was never checked, so the power HAL took I2C_NUM_0 and the
  ADV keyboard driver failed to install (dead keys). Also ~3 s faster boot.
- Fixed: dual-boot table had dropped the u2fkeys partition (U2F key init failed).

## Bruce changes (vs Bruce 1.16)
- ADV-only lean build (no LoRa/FM/Ethernet/GPS/RFID/JS), no SD, Hydra 3-band switch in
  setMHZ + jammer, MISO release, G15 released on deinit.
- Hands the boot record back to ota_0 on start; Config > Power > "Boot Flipper".
- Build fixes: ESP8266SAM yield regex, FastLED pinned 3.10.3, patch.py lib-swap guard.

## IR files
- Flipper /ext/infrared/assets: tv/ac/audio/projectors = official 1.3.4 databases merged
  with the port's (2,225 unique codes). Fans/LEDs omitted (no room).
- Your 3 remotes in Flipper /ext/infrared and Bruce /BruceIR. Validated against both
  parsers: every signal loads in Bruce (100/100, 10/10, 21/21), timings < 65535, <= 1024.

## How it was tested
- Both firmwares compile and link; 18 flasher tests (offsets, CRCs, images) pass in CI.
- Storage images read back byte-identical with an independent FAT driver (pyfatfs) and
  littlefs-python.
- QEMU (Espressif 9.0, ESP32-S3), with emulator gaps stubbed via gdb (SAR ADC, LCD
  DMA, RMT LED; Bluetooth radio unsupported):
  - bootloader reads the table, boots ota_0 (shipping image);
  - boot menu: 3.5 s window, G0 toggles, writes otadata, restarts, bootloader loads Bruce
    from 0x330000;
  - Flipper storage mounts from flash; Flipper wrote 4 settings files and the IR files
    stayed intact (checked with pyfatfs afterwards);
  - keyboard I2C (G8/G9) installs after the fix; CC1101 SPI comes up on the Hydra pins
    and G15 is driven.
- Bruce could not be run in QEMU: stock, unmodified Bruce asserts in ESP-IDF flash init
  there too (framework vs emulator), before any app code.

## Not verified (needs a real Cardputer ADV + Hydra)
Bruce runtime, Bluetooth, RF transmit/receive, IR transmit, keyboard input, display output,
audio (the port never configures the ADV's ES8311 codec, so Flipper sound may be silent).
