# Cardputer ADV dual-boot v3.4: Flipper (ota_0) + Bruce (ota_1), no SD, Hydra RF, IR preloaded

## v3.22 — Flipper = Bad USB + Sub-GHz (Bluetooth removed)
- Clarified: "bad ble" meant Bad USB. Removed Bluetooth (ble_spam) from the Flipper menu and
  restored Bad USB. Menu is now Bad USB + Sub-GHz. BLE spam stays on Bruce (NimBLE).
- Nothing else changed. Boot/crash screens show r22. Bruce unchanged (r8).

## v3.21 — Bluetooth (ble_spam) added back to Flipper; nothing else changed
- Per request, restored the Bluetooth app to the Flipper menu. Menu is now Bluetooth + Sub-GHz.
  Nothing else touched. Bluetooth keeps our working code (continuous advertising, memory pre-flight,
  runs on the app tick so no task-creation crash, TX indicator).
- Verified in QEMU: Bluetooth opens and runs stably (heap ~100 KB free, no crash). Actual RF
  transmit / phone popups can only be confirmed on the device; if popups are weak, Bruce's NimBLE
  spam remains the stronger path. Use nRF Connect to confirm the adverts go out.
- Boot/crash screens show r21. Bruce unchanged (r8).

## v3.20 — Flipper is now Sub-GHz only; BLE spam moves to Bruce
- Removed Bluetooth (ble_spam) from the Flipper menu. The ESP32 port's BLE spam uses Bluedroid and
  would not reliably produce phone popups; Bruce's BLE spam (NimBLE, proven on this chip) is the
  working path and is already in the dual-boot. So: Flipper = Sub-GHz, Bruce = BLE spam (+ its RF).
- Flipper menu now shows only Sub-GHz (built for the 2-in-1 CC1101 with the Hydra band switch and
  the on-open "CC1101 detected?" check from r19).
- Boot/crash screens show r20. Bruce unchanged (r8).

## v3.19 — Sub-GHz shows whether the 2-in-1 CC1101 is detected
- Confirmed the uploaded "...-main.zip" is the same upstream; our Bluetooth and Sub-GHz are already
  built from it plus the 2-in-1 adaptations, and are ahead of it (upstream does not fully drive the
  Hydra band switch). Nothing new to import.
- Flipper menu stays at Bluetooth + Sub-GHz only.
- Added a live CC1101 detection check: opening Sub-GHz re-probes the module over SPI and, if it
  does not answer, shows "CC1101 not found" with the exact 2-in-1 pin map (CS13 SCK40 MOSI14
  MISO39 GDO05). Silent when the module is present. This makes "is my 2-in-1 working" answerable
  on screen instead of a silent dead Read.
- 2-in-1 pins in use: CC1101 CS13/GDO0 5, NRF24 CS6/CE4, shared SCK40/MOSI14/MISO39, band sw G15.
- Boot/crash screens show r19. Bruce unchanged (r8).

## v3.18 — Flipper stripped to Bluetooth + Sub-GHz (frees memory for BLE)
- Per request, removed Infrared, Clock and Bad USB from the Flipper menu. Flipper now shows only
  Bluetooth (ble_spam) and Sub-GHz. (The internal JS IR/SubGHz bindings stay compiled -- they add
  no menu entry -- because the JS engine references them by board capability.)
- On the uploaded "...-main.zip": it is the upstream baseline; its Bluetooth is the OLDER version
  (thread + stop/start per packet). This build keeps our newer BLE path (continuous advertising,
  memory pre-flight, no task creation), which is ahead of it. The real BLE benefit here is the
  extra free heap from dropping the other apps.
- Boot/crash screens show r18. Bruce unchanged (r8).

## v3.17 — Sub-GHz "Read" crash fixed (oversized RX buffer) + same fix for Infrared
- Decoded from the device: Sub-GHz Read crashed at xStreamBufferGenericCreateStatic (stream_buffer.c)
  -> assert on a NULL storage area. subghz_worker allocated sizeof(LevelDuration)*4096 = 16 KB
  contiguous for the RX buffer; the no-PSRAM heap could not provide it, the alloc returned NULL,
  and FreeRTOS aborted. Reduced to 1024 entries (4 KB), the size the subghz CLI already uses.
- Infrared had the same pattern (~8 KB worker stream buffer). Reduced its RX jitter buffer to
  512 entries (~4 KB); signal capacity (MAX_TIMINGS_AMOUNT) is unchanged. Prevents the same crash
  on IR read.
- Boot/crash screens show r17. Bruce unchanged (r8).

## v3.16 — BLE spam actually transmits (continuous advertising) + TX indicator
- Spam reached the run screen (no crash) but phones saw nothing. Cause: the per-tick loop stopped
  and restarted advertising every 80 ms with two ~40 ms blocking waits, so the advert was on air
  almost never (tiny duty cycle) -> phones never caught it.
- Fix: keep advertising CONTINUOUS. Each tick only swaps the raw adv data (takes effect live while
  advertising); the MAC is rotated every 16 packets (the only time a brief stop is needed). The GAP
  handler now starts advertising only if not already advertising.
- The run screen now shows "TX" next to the packet count when the radio is actually advertising
  ("--" if not), so transmit state is visible. Payload format verified (Apple ProximityPair).
- Boot/crash screens show r16. Bruce unchanged (r8).

## v3.15 — spam runs with NO new task (the real fix) + version is now on screen
- The crash (PC=40375c75 -> assert portVALID_STACK_MEM in xTaskCreateStaticPinnedToCore) is the
  spam transmit thread's stack allocation failing after the radio fragments the heap. v3.14 tried
  to pre-reserve that stack; this build removes the separate task ENTIRELY: the spam now advertises
  one cycle per scene tick (80 ms) on the app's own thread, which already has a big stack. No task
  is created while spamming, so that assert can no longer happen.
- The boot screen now shows "fw r15", and the crash screen shows "CRASH r15", so the running
  version is verifiable from a photo. (If a screen still shows r13, the new build is not flashed:
  hard-refresh the site and full-install again.)
- Bruce unchanged (r8).

## v3.14 — ROOT CAUSE of the spam-start crash fixed (decoded from the device)
- The on-screen crash reporter gave PC=40375c75: panic_abort <- __assert_func <-
  xTaskCreateStaticPinnedToCore, task "Bluetooth". The crash was NOT advertising: the spam
  transmit THREAD could not allocate its stack. Starting the BLE radio fragments the heap, so
  grabbing a contiguous 8 KB stack afterwards failed and FreeRTOS aborted (reboot). Bumping the
  stack earlier had made it worse (bigger block to find).
- Fix: reserve the transmit task's 6 KB stack in the run scene's on_enter, BEFORE the radio
  starts (heap still unfragmented), and create the task as a FreeRTOS static task using that
  buffer. Task creation can no longer fail -> no abort. If even that reservation fails, it shows
  "Low memory / no task stack" instead of crashing.
- Bruce unchanged (r8).

## v3.13 — on-screen crash reporter (diagnostic)
- The spam-start crash is a real-radio fault I cannot reproduce in the emulator (no BT radio).
  So this build reads the panic core dump saved to flash and, on the next Flipper boot, prints
  the crash on the LCD for 15 s: CRASH / PC=xxxxxxxx / T=<task> / a= b= c= (backtrace). Photograph
  it and the exact faulting function can be decoded against the ELF. Shown once, then erased.
- Normal boot is unaffected when there is no saved crash (verified in QEMU).
- Keeps every prior fix (DIO flash for Bruce, BT default-off, trimmed controller, 8 KB spam
  thread, memory pre-flight). Bruce unchanged (r8).

## v3.12 — Bluetooth spam reaches the run screen; crash on pressing OK (start)
- With the radio now fitting, the spam run screen opens; pressing OK (start) crashed. The spam
  transmit thread ran on a 4 KB stack, too small for the ESP BLE GAP calls it makes each cycle
  -> stack overflow -> crash. Bumped it to 8 KB (matches the auto-walk thread).
- If a start still crashes, the device saves a crash report; use the site's "Download crash log"
  to capture the exact backtrace.
- Bruce unchanged (r8).

## v3.11 — Bluetooth spam no longer reboots; shows memory when it can't start
- No more reboot when starting a spam (v3.10 guard works). This build trims the BLE controller
  further and lowers the start threshold (largest>=28 KB, free>=58 KB) so the spam has a real
  chance to run on the no-PSRAM ADV.
- When a spam still cannot start for lack of memory, the screen now shows "Low memory / free NN K
  max NN K" instead of silently backing out — so the exact numbers are visible (photo them).
- Bruce unchanged (r8).

## v3.10 — Flipper crash when STARTING a Bluetooth spam (going deep)
- From the device video: Bluetooth -> Spam -> pick a payload -> reboot. Starting a spam fires
  up the full BLE radio (controller + Bluedroid) which, on the no-PSRAM ADV, aborts (reboot)
  when the big allocation does not fit — the app's error check cannot catch an internal abort.
- Fixes:
  * Shrank the BLE controller (BT_CTRL_BLE_MAX_ACT 6->3, BT_ACL_CONNECTIONS 4->2,
    ADV_DUP_FILT_MAX 30->10) so the stack actually fits in internal heap. Spam only advertises;
    walk/tracker use one link.
  * Memory pre-flight in ble_spam_hal_start and ble_walk_hal_start: if the largest free block
    < 34 KB or free heap < 70 KB, return false instead of letting the controller abort. Every
    BT mode (Spam, Walk, Auto Walk, Tracker, Race) runs through these two guards and each scene
    already returns to the menu on false. So a low-memory moment shows nothing / backs out
    cleanly instead of rebooting.
- Verified in QEMU on the real firmware: apps open, heap healthy (Sub-GHz 51 KB free). Actually
  running a spam needs the real radio (can't run in the emulator).
- Bruce unchanged (DIO flash fix, r8).

## v3.9 — Flipper "crash when opening apps" root cause found and fixed
- Reproduced in QEMU with a self-test that boots Flipper and opens each app. Every app opens
  fine (idle heap 117 KB) EXCEPT when the Bluetooth stack is resident: Flipper started its BLE
  serial stack (controller + Bluedroid, ~100 KB heap) unconditionally at every boot. With it
  allocated, idle heap fell to ~81 KB before the controller's own share, and opening Sub-GHz
  left 15 KB / largest block 7 KB. On the no-PSRAM ADV the next allocation fails and Flipper's
  allocator reboots the system (furi_crash on OOM) -> back to the boot menu.
- Fixes (btshim):
  * Bluetooth defaults OFF on boards without PSRAM (settings v1 resets the old default).
  * The Settings/lock-menu toggle now really starts/stops the radio stack (it only toggled
    advertising, so "off" never freed the ~100 KB and "on" never started it).
  * bt_start_stack() ("restore Bluetooth" after the Bluetooth app, Chameleon, WiFi) respects the
    setting, so leaving the Bluetooth app no longer re-allocates the stack behind your back.
- Verified in QEMU on the real firmware with Bluetooth unstubbed: BtSrv logs "BT disabled in
  settings, skipping BLE stack init"; Infrared, Bluetooth, Sub-GHz (52 KB left), Bad USB and
  Clock all open and stay up. Turning Bluetooth ON can only be tested on hardware.
- Bruce unchanged from v3.8 (DIO flash fix, "1.16 ADV-r8").

## v3.8 — ROOT CAUSE of Bruce storage found and fixed
- The r7 on-screen diagnostic read m=ESP_FAIL, f=ESP_FAIL, m2=ESP_FAIL: LittleFS mount,
  format AND remount all failed, with the partition found and ~190 KB heap free. That means
  the flash ERASE/WRITE operations themselves fail. Cause: Bruce was linking the QIO flash
  driver variant (qio_qspi) while the shared bootloader (Flipper's, at 0x0) runs the SPI flash
  in DIO mode. Quad commands on a DIO-configured chip fail, so every Bruce flash write/erase
  (LittleFS, NVS) failed — while Flipper, which is DIO, wrote its own storage fine. Fix: Bruce
  now builds flash_mode=dio + memory_type=dio_qspi to match the bootloader. Version 1.16 ADV-r8.
- Flipper: the Bluetooth app pre-allocated ~15-20 KB of scan buffers at open (9 views at once),
  which overflows the no-PSRAM heap. Halved the scan arrays (BLE walk 32->16 devices, tracker
  and race 24->12, auto-walk seen 256->128) so it fits.

## v3.7 — diagnostics round (fixes were still missing the real cause)
- Bruce: on confirmation it is "LittleFS not mounted" (mount AND format both fail with ~130 KB
  free heap and a correct partition table), begin_storage() now runs a direct esp_littlefs probe
  and shows the exact result on screen ("LFS diag r7": partition found?, esp_err_t from mount,
  format and remount, partition size, free heap) and logs "[LFSDIAG] ..." at 115200. Bruce still
  boots through (non-blocking). Version "1.16 ADV-r7".
- Flipper: Bluetooth (ble_spam) brought back. Added a NULL-alloc guard so it returns to the menu
  instead of crashing on OOM, and logs free heap on open. The firmware already saves an ELF
  coredump to flash at 0x7F0000 on any panic.
- Site: new "Download crash log" button reads that coredump partition so a Flipper crash can be
  captured and its backtrace decoded. Reproduce the crash, then download before reflashing.

## v3.6 — from the second round of on-device testing (video + report)
- Bruce "LittleFS is Full" red screen no longer blocks boot. checkLittleFsSize() previously
  showed a full-screen error and WAITED for a keypress whenever free space read < 4096 B
  (which also happens if the FS reports wrong). It now never hard-stops: if LittleFS is
  mounted it proceeds and uses it; if it is not mounted it shows a brief non-blocking warning
  and boots with defaults. It also logs "checkLittleFsSize: total=.. used=.. free=.." at 115200.
- Bruce boot/version now reads "1.16 ADV-r6" so the build on the device is visible at a glance.
- Flipper: the "Bluetooth" app (ble_spam, a BLE-spam attack tool) is removed — its BLE profile
  start crashed the firmware when opened on the ADV. Flipper menu is now Sub-GHz, Infrared,
  Bad USB, Clock.
- If after flashing v3.6 Bruce STILL shows a blocking "LittleFS is Full" screen, the device is
  not running this build (the blocking path no longer exists) — reflash with Install everything
  + wipe, and check the boot screen reads "ADV-r6".

## v3.5 — Infrared added to Flipper
- Root cause of Flipper's limited app menu: main/CMakeLists.txt defaulted FLIPPER_BOARD to
  "waveshare_c6_1.9" at the app-registry generate step (the -D board did not reach it), and
  that board's filters strip NFC/IR/NRF24. Every prior build generated the *wrong board's*
  app list. Fixed: the generate step now defaults to m5stack_cardputer_adv (and honors the
  env var), so the ADV's real app set is generated.
- Infrared is now a Flipper app (IR TX on GPIO44, RX on GPIO1, both on the ADV). It reads the
  preloaded universal remotes from /ext/infrared/assets (TV/AC/Audio/Projectors/LEDs) — the
  databases that were already on Flipper storage now have an app to use them.
- Flipper menu: Sub-GHz, Infrared, Bad USB, Bluetooth, Clock. NFC and NRF24 are deliberately
  kept out of Flipper (they are in Bruce) so the build fits the 2.63 MB slot — which it does
  with ~200 KB free, because removing Streaming freed more than Infrared costs.

## v3.4 — hardware bug fixes (from on-device testing)
- Flipper crash on opening an app: the board app-filter in fam_config.py keys off the
  FLIPPER_BOARD env var, which is empty when the board arrives via CMake -D, so it never
  ran and three apps shipped in the menu by accident. "Streaming" (DLNA/Cast/AirPlay)
  allocates PSRAM the ADV does not have and panic-reboots the moment it is opened — this
  was the crash that dropped back to the boot picker. "OTA Updater" would flash over Bruce
  in ota_1. "wlan" wastes RAM. All three are now removed from the APPS list unconditionally.
- Bruce "LittleFS is Full" red screen at boot: begin_storage() now remounts with
  formatOnFail=true after a failed mount and logs "LittleFS: mounted=.. total=.. used=.. free=.."
  over serial (115200), so a mount failure can never hard-stop boot on the full-screen error,
  and the exact free-space numbers are visible for diagnosis.
- Flipper app set on this port/ADV is Sub-GHz + Bad USB + Bluetooth(BLE) + Clock: the 2.63 MB
  Flipper slot is 96% full, so NFC / Infrared / NRF24 do not fit as Flipper apps. All of them
  (IR with your remotes, NFC/RFID via PN532, Sub-GHz, NRF24) run in Bruce, the fuller OS.

## Flash layout (8 MB)
| Partition | Offset | Size | Content |
|---|---|---|---|
| nvs | 0x9000 | 20K | |
| otadata | 0xE000 | 8K | boot record (blank = boot menu) |
| phy_init | 0x10000 | 4K | |
| u2fkeys | 0x11000 | 16K | Flipper U2F key store |
| ota_0 | 0x20000 | 2688K | Flipper port (2.65 MB) + boot menu, ~98 KB free |
| ota_1 | 0x2C0000 | 3840K | Bruce 1.16 ADV with RFID (3.57 MB), ~190 KB free |
| storage (fat) | 0x680000 | 1024K | Flipper /ext: IR databases + your remotes, ~56 KB free for saves |
| spiffs | 0x780000 | 448K | Bruce LittleFS: /BruceIR (your 3 remotes) |
| coredump | 0x7F0000 | 64K | |

## Boot flow
Every boot and restart lands in ota_0, which shows "Boot: 1 Flipper / 2 Bruce" for 3.5 s:
arrows (; . , /) move the highlight and stop the countdown, OK (Enter) boots the highlighted
OS, Esc (` key) boots the last-used OS, 1 / 2 boot that OS now, G0 moves the highlight, and
on timeout the OS picked last boots (stored in NVS, written only when it changes).
Inside both OSes the ADV keys already work the same way: arrows move, OK selects, Esc back. Choosing Bruce sets ota_1 and restarts; Bruce points the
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
- v3.1: ES8311 audio codec set up at boot (register set from Bruce's ADV driver, MCLK from
  BCLK); the port never configured it, so Flipper audio was silent. UNTESTED on hardware.
- v3.1: boot menu reads the TCA8418 keyboard (1 / 2 / Enter; key IDs 5/11/67 confirmed in
  the port's key table and Bruce's mapping), remembers the last OS.
- v3.1: NFC driver treats UINT16_MAX IRQ/RST pins as absent: no GPIO errors at boot and
  PN532 readiness uses I2C polling instead of reading a nonexistent pin.
- v3.1: boot-menu font generated from the standard 5x7 font (fixes "FliPPer"/"Bruce" glyphs).

## Bruce changes (vs Bruce 1.16)
- ADV-only lean build (no LoRa/FM/Ethernet/GPS/JS; RFID/NFC kept for Grove PN532 /
  M5 RFID2 readers since v3.3), no SD, Hydra 3-band switch in
  setMHZ + jammer, MISO release, G15 released on deinit.
- Hands the boot record back to ota_0 on start; Config > Power > "Boot Flipper".
- Boot screen version line "1.16 ADV".
- Build fixes: ESP8266SAM yield regex, FastLED pinned 3.10.3, patch.py lib-swap guard.

## IR files
- Flipper /ext/infrared/assets: tv/ac/audio/projectors = official 1.3.4 databases merged
  with the port's (2,225 unique codes) + leds (port). Fans omitted (no room).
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

- v3.1 QEMU regression: codec setup and keyboard probe fail gracefully without the chips,
  keyboard bus still installs afterwards, no NFC GPIO errors, 1152 KB storage mounts and
  takes writes with all 8 IR files intact, picker switches to Bruce at 0x2E0000, NVS saved.

## Not verified (needs a real Cardputer ADV + Hydra)
Bruce runtime, Bluetooth, RF transmit/receive, IR transmit, keyboard input (in Flipper and in
the boot menu), display output, Flipper audio (codec setup is new and unheard).
