# Cardputer ADV dual-boot web flasher

Live: https://gomeme2258-jpg.github.io/cardputer-adv-flasher/

Firmware: Flipper ESP32 port (ota_0) + Bruce 1.16 (AGPL-3.0, ota_1). Source patches: `source/flipper-esp32-port-adv-hydra.patch`, `source/bruce-1.16-cardputer-adv-dualboot.patch`. Layout, changes and test results: `source/BUILD-NOTES.md`.

A static site that runs in Chrome or Edge on desktop. Web Serial needs `https://` or `http://localhost`, and it won't run inside a sandboxed iframe.

## Run locally (fastest)
    cd flasher && python3 -m http.server 8000
Then open http://localhost:8000 in Chrome.

## Host on GitHub Pages
1. Create a repo and push the *contents* of this folder (`index.html` at the root).
2. Go to Settings → Pages → Deploy from branch → `main` / root.
3. Open `https://<you>.github.io/<repo>/`.

Any static HTTPS host works too (Netlify, Cloudflare Pages). It needs no server code.

## After a rebuild
Copy the new images into `firmware/` (full.bin, flipper.bin, bruce.bin, flipper-storage.bin, bruce-storage.bin), then run:
    python3 make_manifest.py
The page refuses to flash any file whose SHA-256 doesn't match the manifest.

## Tests
    node test/lib.test.mjs firmware/full.bin firmware/flipper.bin firmware/bruce.bin firmware/flipper-storage.bin firmware/bruce-storage.bin
