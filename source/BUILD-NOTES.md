# Bruce 1.16 – Cardputer ADV, no SD card, CC1101 + NRF24 2-in-1, dual app slots

## Files
| File | Flash at | Purpose |
|---|---|---|
| `bruce-cardputer-adv-dualboot-FULL-0x0.bin` | `0x0` | Bootloader + partition table + otadata + Bruce. First flash / recovery. |
| `bruce-cardputer-adv-slotA-0x10000.bin` | `0x10000` | Bruce app only (update slot A without touching slot B). |
| `bruce-1.16-cardputer-adv-dualboot.patch` | – | All source changes against stock Bruce 1.16 (`patch -p1`). |

## Flash layout (8 MB, no SD)
| Name | Type | Offset | Size |
|---|---|---|---|
| nvs | data | 0x9000 | 20K |
| otadata | data | 0xE000 | 8K |
| app0 (slot A, Bruce) | ota_0 | 0x10000 | 4352K (Bruce uses 3.9 MB, 359 KB headroom) |
| app1 (slot B) | ota_1 | 0x450000 | 2560K |
| spiffs (LittleFS: Bruce config + your files) | data | 0x6D0000 | 1152K |
| coredump | data | 0x7F0000 | 64K |

## Radio pin map (ADV EXT 2.54-14P header)
| Signal | CC1101 | NRF24L01 |
|---|---|---|
| SCK | G40 | G40 |
| MOSI | G14 | G14 |
| MISO | G39 | G39 |
| CS | **G13** | **G6** |
| GDO0 / CE | **G5** (GDO0) | **G4** (CE) |

Both radios share one SPI bus with separate CS lines. With no SD card fitted the bus belongs to the radios only.
If your 2-in-1 board's silkscreen shows different pins, change the `-DADV_*` flags in
`boards/m5stack-cardputer/m5stack-cardputer-adv-dualboot.ini`. Bruce forces these pins at every boot on the ADV,
so changing them in Bruce's pin menu does **not** stick.

## Pin conflicts on the ADV
- **GPS (stock default RX G15 / TX G13):** TX on G13 is the CC1101 CS. This build moves GPS TX to Grove G1.
- **LoRa CAP module (CS G5, RST G3, DIO0 G4):** uses the same pins as the 2-in-1 board (G5 = GDO0, G4 = CE). Fit only one of them.
- **IR/RF single-pin menus offer "ADV 4/5/6/13":** don't pick those while the 2-in-1 board is fitted.
- **G5 driven HIGH at boot:** stock Bruce does this for SD compatibility, which fights the CC1101 GDO0 output. It is removed in this build.
- **G0:** this is a strapping pin. Holding it while you switch on enters ROM download mode.
- Free while the radios are fitted: Grove G1/G2, G3, G15.

## Dual boot: how to use it
- **Bruce to slot B:** switch the device on, then press **G0 within 0.7 s** (*not* during power-on). Or use *Config → Power → Boot Slot B*.
- **Slot B back to Bruce:** a third-party firmware has no switch code. Erase otadata and the bootloader falls back to slot A:
  `esptool.py --chip esp32s3 erase_region 0xE000 0x2000`
- An empty slot B is detected, so Bruce just keeps booting.

## Commands
Build:
```
pio run -e m5stack-cardputer-adv-dualboot
```
First flash (this wipes everything):
```
esptool.py --chip esp32s3 --baud 921600 write_flash 0x0 bruce-cardputer-adv-dualboot-FULL-0x0.bin
```
Install a second firmware into slot B (app binary, max 2560 KB, built for ESP32-S3 8 MB):
```
esptool.py --chip esp32s3 --baud 921600 write_flash 0x450000 slotB-app.bin
```
Update Bruce only:
```
esptool.py --chip esp32s3 --baud 921600 write_flash 0x10000 bruce-cardputer-adv-slotA-0x10000.bin
```

## Build fixes made to stock 1.16
1. **ESP8266SAM `implicit declaration of function 'sam_yield'`:** the `patch_library_conflicts.py` regex missed the new `yield(void)` signature. Fixed.
2. **FastLED `^3.10.3` now resolves to 3.10.10**, which has `template <typename FP>`. That clashes with Bruce's `-DFP=1` font flag and gives dozens of `expected nested-name-specifier` errors. FastLED is now pinned to `@3.10.3`.
3. **`cannot find -lnet80211`:** `patch.py` moved `libnet80211.a` away even when its objcopy step failed, for example when `pio` is not on PATH. It is now guarded and self-heals.
   Manual repair: in `~/.platformio/packages/framework-arduinoespressif32-libs/esp32s3/lib/`, rename `libnet80211.a.old` to `libnet80211.a` and delete `.patched`.
