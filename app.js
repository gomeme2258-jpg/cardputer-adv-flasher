import { ESPLoader, Transport, ESPRESSIF_VID } from "./vendor/esptool-js-0.7.1.js";
import { LAYOUT, SLOT, makeOtadata, readOtadata, inspectApp, prepareApp, fmtSize, md5hex } from "./lib.js";

{
  const $ = (id) => document.getElementById(id);
  const hex = (n) => "0x" + n.toString(16).toUpperCase();
  const BAUD = 921600;

  let port = null, transport = null, loader = null, busy = false;
  let manifest = null, slotBFile = null, restoreFile = null, slotBValid = false;
  let mon = null; // {reader, keep}

  // ---------- static tables ----------
  const pins = [["SCK", "G40", "G40"], ["MOSI", "G14", "G14"], ["MISO", "G39", "G39"], ["CS", "G13", "G6"], ["GDO0 / CE", "G5", "G4"]];
  $("pinRows").innerHTML = pins.map(([s, a, b]) => `<tr><td>${s}</td><td class="pin">${a}</td><td class="pin">${b}</td></tr>`).join("");
  const layout = [["Bootloader + table", 0, 0x9000], ["nvs", 0x9000, 0x5000], ["otadata (boot record)", LAYOUT.otadata.offset, LAYOUT.otadata.size], ["u2fkeys (Flipper U2F)", 0x11000, 0x4000],
    ["ota_0: Flipper + boot menu", LAYOUT.flipper.offset, LAYOUT.flipper.size], ["ota_1: Bruce", LAYOUT.bruce.offset, LAYOUT.bruce.size],
    ["Flipper /ext (FAT, IR remotes)", LAYOUT.flipperFs.offset, LAYOUT.flipperFs.size], ["Bruce LittleFS (/BruceIR)", LAYOUT.bruceFs.offset, LAYOUT.bruceFs.size], ["coredump", 0x7F0000, 0x10000]];
  $("layoutRows").innerHTML = layout.map(([n, o, s]) => `<tr><td>${n}</td><td class="pin">${hex(o)}</td><td>${fmtSize(s)}</td></tr>`).join("");

  // device drawing: keyboard 4 x 14 and EXT header pins
  {
    let k = "";
    for (let r = 0; r < 4; r++) for (let c = 0; c < 14; c++) {
      const x = 48 + c * 53.5, y = 252 + r * 62;
      k += `<rect x="${x}" y="${y}" width="46" height="52" rx="8" fill="${(r === 0 && c === 0) || (r === 3 && c < 2) ? "#3d4450" : "#2b3037"}" stroke="#1a1d21"/>`;
    }
    document.getElementById("keys").innerHTML = k;
    let p = "";
    for (let i = 0; i < 7; i++) p += `<circle cx="${670 + i * 15}" cy="169" r="3.4"/>`;
    document.getElementById("pins").innerHTML = p;
  }

  // ---------- ui helpers ----------
  const logEl = $("log");
  const log = (s, cls) => {
    logEl.textContent += s + "\n";
    logEl.scrollTop = logEl.scrollHeight;
    if (cls === "err") console.error(s);
  };
  const terminal = { clean() {}, writeLine: (d) => log(d), write: (d) => { logEl.textContent += d; logEl.scrollTop = logEl.scrollHeight; } };

  function screen(l1, l2 = "", frac = null, led = null) {
    $("scrLine1").textContent = l1;
    $("scrLine2").textContent = l2;
    if (frac !== null) $("scrBar").setAttribute("width", String(Math.round(288 * Math.max(0, Math.min(1, frac)))));
    if (led) $("led").setAttribute("fill", led);
  }
  function status(text, frac = null) {
    $("status").textContent = text;
    if (frac === null) { $("pct").textContent = ""; $("barFill").style.width = "0"; }
    else { $("pct").textContent = Math.floor(frac * 100) + "%"; $("barFill").style.width = (frac * 100).toFixed(1) + "%"; }
  }
  function refreshButtons() {
    const c = !!loader && !busy;
    for (const b of document.querySelectorAll("button.act")) b.disabled = !c;
    $("btnSlotB").disabled = !c || !slotBFile;
    $("btnRestore").disabled = !c || !restoreFile;
    $("btnFull").disabled = $("btnUpdateFlipper").disabled = $("btnUpdateBruce").disabled = $("btnRestoreIR").disabled = !c || !manifest;
    $("btnConnect").disabled = !!loader || busy || !("serial" in navigator) || !!mon;
    $("btnDisconnect").disabled = !loader || busy;
    $("btnMon").disabled = busy || !!loader || !("serial" in navigator);
    $("btnMon").textContent = mon ? "Close console" : "Open console (115200)";
    if (mon) $("btnMon").disabled = false;
    $("btnMonReset").disabled = !mon;
  }

  // ---------- environment checks ----------
  if (!("serial" in navigator) || !window.isSecureContext) {
    $("noSerial").hidden = false;
    screen("No Web Serial", "use desktop Chrome", 0, "#ff5a52");
  } else {
    try {
      if (document.featurePolicy && !document.featurePolicy.allowsFeature("serial")) {
        $("noSerial").hidden = false;
        $("noSerial").innerHTML = "This page is inside a frame that blocks Web Serial. Open it directly in its own tab.";
      }
    } catch {}
  }

  // ---------- firmware download + verify ----------
  const fwCache = {};
  async function sha256hex(buf) {
    const h = await crypto.subtle.digest("SHA-256", buf);
    return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
  }
  async function getFirmware(key) {
    if (fwCache[key]) return fwCache[key];
    const ent = manifest[key];
    status(`Downloading ${ent.file}`, 0);
    // Checksum in the URL: a new build is a new URL, so a cached old file can never be flashed.
    const res = await fetch("firmware/" + ent.file + "?v=" + ent.sha256.slice(0, 16), { cache: "no-store" });
    if (!res.ok) throw new Error(`Download failed: HTTP ${res.status} for ${ent.file}`);
    const total = ent.size;
    const reader = res.body.getReader();
    const out = new Uint8Array(total);
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (got + value.length > total) throw new Error(`${ent.file} is bigger than the manifest says. Re-run make_manifest.py.`);
      out.set(value, got);
      got += value.length;
      status(`Downloading ${ent.file} (${fmtSize(got)} / ${fmtSize(total)})`, got / total);
    }
    if (got !== total) throw new Error(`${ent.file}: got ${got} bytes, expected ${total}.`);
    const sum = await sha256hex(out);
    if (sum !== ent.sha256) throw new Error(`${ent.file}: SHA-256 mismatch. The file on the server doesn't match the manifest.`);
    log(`${ent.file}: ${fmtSize(total)}, SHA-256 verified`);
    return (fwCache[key] = out);
  }

  // Always the latest build: never use a cached manifest.
  fetch("firmware/manifest.json?t=" + Date.now(), { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error("HTTP " + r.status))))
    .then((m) => {
      manifest = m;
      $("fwInfo").textContent = `${m.version} (built ${m.built}) \u00b7 Flipper ${fmtSize(m.flipper.size)} + Bruce ${fmtSize(m.bruce.size)} + IR remotes`;
      $("mainVersion").textContent = `${m.version} \u2014 ${m.channel === "final" ? "final build" : "latest"}, built ${m.built}`;
      $("mainImage").textContent = `${m.full.file}, ${fmtSize(m.full.size)} at 0x0 (Flipper + boot menu, Bruce, both IR storages)`;
      $("mainSha").textContent = m.full.sha256;
      refreshButtons();
    })
    .catch((e) => { $("fwInfo").textContent = "manifest.json missing: " + e.message; $("mainVersion").textContent = "could not load the latest build: " + e.message; });

  // ---------- connect ----------
  async function connect() {
    busy = true; refreshButtons();
    try {
      const filters = $("allPorts").checked ? [] : [{ usbVendorId: ESPRESSIF_VID }];
      port = await navigator.serial.requestPort({ filters });
      transport = new Transport(port, false);
      screen("Connecting…", "", 0, "#ffd24a");
      status("Connecting");
      loader = new ESPLoader({ transport, baudrate: BAUD, terminal, debugLogging: false });
      const chip = await loader.main();
      if (!/ESP32-S3/i.test(chip)) {
        log(`This is ${chip}, not an ESP32-S3. The Cardputer ADV uses an ESP32-S3.`);
        throw new Error("Wrong chip: " + chip);
      }
      $("devChip").textContent = chip;
      $("devMac").textContent = await loader.chip.readMac(loader);
      const fs = await loader.detectFlashSize();
      $("devFlash").textContent = fs || "unknown";
      if (fs && fs !== "8MB") log(`Warning: flash reports ${fs}. This build needs 8 MB.`);
      await readDeviceState();
      screen("Connected", chip.split(" ")[0], 0, "#2fd1b0");
      status("Connected");
    } catch (e) {
      log("Connect failed: " + (e.message || e), "err");
      status("Connect failed");
      screen("Connect failed", "hold G0 + plug USB", 0, "#ff5a52");
      await dropConnection();
    } finally {
      busy = false; refreshButtons();
    }
  }

  async function readDeviceState() {
    const ota = await loader.readFlash(LAYOUT.otadata.offset, LAYOUT.otadata.size);
    const sel = readOtadata(ota); // null/0 -> Flipper, 1 -> Bruce
    const fh = await loader.readFlash(LAYOUT.flipper.offset, 0x200);
    const bh = await loader.readFlash(LAYOUT.bruce.offset, 0x200);
    const fi = inspectApp(fh), bi = inspectApp(bh);
    $("devSlotA").textContent = fh[0] !== 0xE9 ? "empty" : fi.ok ? `${fi.project} ${fi.version}`.trim() : fi.error;
    $("devSlotB").textContent = bh[0] !== 0xE9 ? "empty" : bi.ok ? `${bi.project} ${bi.version}`.trim() : bi.error;
    $("devBoot").textContent = sel === 1 ? "Bruce (ota_1), once" : "Boot menu (Flipper, ota_0)";
  }

  async function dropConnection() {
    try { if (transport) await transport.disconnect(); } catch {}
    loader = null; transport = null; port = null; slotBValid = false;
    for (const id of ["devChip", "devFlash", "devMac", "devBoot", "devSlotA", "devSlotB"]) $(id).textContent = id === "devChip" ? "not connected" : "-";
    refreshButtons();
  }

  // ---------- generic flash job ----------
  async function job(name, fn) {
    if (busy || !loader) return;
    busy = true; refreshButtons();
    log(`\n== ${name} ==`);
    screen(name, "", 0, "#ffd24a");
    try {
      await fn();
      log(`${name}: done`);
      status(`${name}: done`, 1);
      screen("Done", name, 1, "#2fd1b0");
    } catch (e) {
      log(`${name} FAILED: ${e.message || e}`, "err");
      status(`${name} failed. See the log.`);
      screen("Failed", "see log", null, "#ff5a52");
    } finally {
      busy = false; refreshButtons();
    }
  }

  async function write(files, { eraseAll = false, reset = true } = {}) {
    const total = files.reduce((s, f) => s + f.data.length, 0);
    const done = files.map(() => 0);
    await loader.writeFlash({
      fileArray: files.map((f) => ({ data: f.data, address: f.address })),
      flashMode: "keep", flashFreq: "keep", flashSize: "keep",
      eraseAll, compress: true,
      reportProgress: (i, written) => {
        done[i] = written;
        const frac = done.reduce((a, b) => a + b, 0) / total;
        status(`Writing ${files[i].label}`, frac);
        screen("Flashing", files[i].label, frac);
      },
      calculateMD5Hash: (img) => md5hex(img),
    });
    log("Write verified (MD5)");
    if (reset) {
      log("Resetting device…");
      await loader.after("hard_reset");
      await dropConnection();
      log("Device restarted. Connect again for anything else.");
    }
  }

  $("btnConnect").onclick = connect;
  $("btnDisconnect").onclick = async () => { await dropConnection(); status("Disconnected"); screen("Plug in USB-C", "then press Connect", 0, "#333"); };

  $("btnFull").onclick = () => job(`Install everything (${manifest.version})`, async () => {
    const full = await getFirmware("full");
    log(`Flashing the complete build ${manifest.version}: ${manifest.full.file}, SHA-256 ${manifest.full.sha256}`);
    if ($("optWipe").checked) { status("Erasing whole chip (about 30 s)"); screen("Erasing", "whole chip"); }
    await write([{ data: full, address: 0, label: "bootloader + Bruce" }], { eraseAll: $("optWipe").checked });
  });

  $("btnUpdateFlipper").onclick = () => job("Update Flipper", async () => {
    const app = await getFirmware("flipper");
    await write([
      { data: app, address: LAYOUT.flipper.offset, label: "Flipper (ota_0)" },
      { data: makeOtadata(SLOT.flipper), address: LAYOUT.otadata.offset, label: "boot record" },
    ]);
  });
  $("btnUpdateBruce").onclick = () => job("Update Bruce", async () => {
    const app = await getFirmware("bruce");
    await write([
      { data: app, address: LAYOUT.bruce.offset, label: "Bruce (ota_1)" },
      { data: makeOtadata(SLOT.bruce), address: LAYOUT.otadata.offset, label: "boot record" },
    ]);
  });

  function slotTarget() { return $("slotSel").value === "flipper" ? LAYOUT.flipper : LAYOUT.bruce; }
  $("fileB").onchange = async () => {
    slotBFile = null;
    const f = $("fileB").files[0];
    const el = $("fileBInfo");
    if (f) {
      const r = prepareApp(new Uint8Array(await f.arrayBuffer()), slotTarget().size);
      if (r.ok) {
        slotBFile = r.data;
        el.className = "fileinfo ok";
        el.textContent = `${f.name}: ${r.note}, ${fmtSize(r.data.length)} of ${fmtSize(slotTarget().size)}${r.project ? `, ${r.project} ${r.version}` : ""}`;
      } else {
        el.className = "fileinfo bad";
        el.textContent = `${f.name}: ${r.error}`;
      }
    } else { el.className = "fileinfo"; el.textContent = "No file chosen."; }
    refreshButtons();
  };
  $("slotSel").onchange = () => { if ($("fileB").files[0]) $("fileB").onchange(); };
  $("btnSlotB").onclick = () => job("Write custom app", async () => {
    const isFlip = $("slotSel").value === "flipper";
    const files = [{ data: slotBFile, address: slotTarget().offset, label: isFlip ? "Flipper slot" : "Bruce slot" }];
    if ($("optBootB").checked) files.push({ data: makeOtadata(isFlip ? SLOT.flipper : SLOT.bruce), address: LAYOUT.otadata.offset, label: "boot record" });
    await write(files, { reset: $("optBootB").checked });
    if (!$("optBootB").checked) await readDeviceState();
  });

  $("btnRestoreIR").onclick = () => job("Restore IR files", async () => {
    const f = await getFirmware("flipperFs"), b = await getFirmware("bruceFs");
    await write([
      { data: f, address: LAYOUT.flipperFs.offset, label: "Flipper /ext (IR remotes)" },
      { data: b, address: LAYOUT.bruceFs.offset, label: "Bruce /BruceIR" },
    ]);
  });

  $("btnBootA").onclick = () => job("Boot Flipper", () => write([{ data: makeOtadata(SLOT.flipper), address: LAYOUT.otadata.offset, label: "boot record" }]));
  $("btnBootB").onclick = () => job("Boot Bruce", () => write([{ data: makeOtadata(SLOT.bruce), address: LAYOUT.otadata.offset, label: "boot record" }]));

  $("btnCrashLog").onclick = () => job("Download crash log", async () => {
    // Coredump partition (ELF format) lives at 0x7F0000, 64 KB.
    const data = await loader.readFlash(0x7F0000, 0x10000, (_p, got) => {
      status(`Reading crash log (${fmtSize(got)})`, got / 0x10000);
    });
    // Empty when no crash has been saved (all 0xFF).
    const allFF = data.every((b) => b === 0xff);
    if (allFF) { log("No crash log present (device has not panicked since last erase)."); screen("No crash", "log saved"); return; }
    log(`Crash log ${fmtSize(data.length)}, MD5 ${md5hex(data)} — send this file to decode the backtrace.`);
    const mac = $("devMac").textContent.replace(/:/g, "");
    const a2 = document.createElement("a");
    a2.href = URL.createObjectURL(new Blob([data], { type: "application/octet-stream" }));
    a2.download = `cardputer-adv-crashlog-${mac}.bin`;
    document.body.append(a2); a2.click(); a2.remove();
    setTimeout(() => URL.revokeObjectURL(a2.href), 10000);
  });

  $("btnBackup").onclick = () => job("Backup", async () => {
    const size = LAYOUT.flashSize;
    const t0 = performance.now();
    const data = await loader.readFlash(0, size, (_p, got) => {
      status(`Reading flash (${fmtSize(got)} / ${fmtSize(size)})`, got / size);
      screen("Backing up", fmtSize(got), got / size);
    });
    log(`Read ${fmtSize(data.length)} in ${((performance.now() - t0) / 1000).toFixed(0)} s, MD5 ${md5hex(data)}`);
    const mac = $("devMac").textContent.replace(/:/g, "");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([data], { type: "application/octet-stream" }));
    a.download = `cardputer-adv-backup-${mac}-${new Date().toLocaleDateString("sv")}.bin`;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  });

  $("fileRestore").onchange = async () => {
    restoreFile = null;
    const f = $("fileRestore").files[0];
    const el = $("fileRestoreInfo");
    if (f) {
      const d = new Uint8Array(await f.arrayBuffer());
      if (d.length !== LAYOUT.flashSize) { el.className = "fileinfo bad"; el.textContent = `${f.name}: ${fmtSize(d.length)}, but a full backup is exactly 8 MB.`; }
      else if (d[0] !== 0xE9) { el.className = "fileinfo bad"; el.textContent = `${f.name}: no bootloader at 0x0, so this isn't a flash backup.`; }
      else { restoreFile = d; el.className = "fileinfo ok"; el.textContent = `${f.name}: 8 MB full backup, ready`; }
    } else { el.className = "fileinfo"; el.textContent = "Restore: no file chosen."; }
    refreshButtons();
  };
  $("btnRestore").onclick = () => job("Restore", () => write([{ data: restoreFile, address: 0, label: "full backup" }]));

  // ---------- serial console ----------
  const conEl = $("console");
  $("btnMonClear").onclick = () => { conEl.textContent = ""; };
  $("btnMon").onclick = async () => {
    if (mon) { mon.keep = false; try { await mon.reader.cancel(); } catch {} return; }
    try {
      const p = await navigator.serial.requestPort({ filters: $("allPorts").checked ? [] : [{ usbVendorId: ESPRESSIF_VID }] });
      await p.open({ baudRate: 115200 });
      mon = { port: p, reader: p.readable.getReader(), keep: true };
      refreshButtons();
      const dec = new TextDecoder();
      conEl.textContent += "--- console open ---\n";
      while (mon.keep) {
        const { value, done } = await mon.reader.read();
        if (done) break;
        conEl.textContent += dec.decode(value, { stream: true });
        if (conEl.textContent.length > 200000) conEl.textContent = conEl.textContent.slice(-150000);
        conEl.scrollTop = conEl.scrollHeight;
      }
    } catch (e) {
      conEl.textContent += `\n--- ${e.message || e} ---\n`;
    } finally {
      if (mon) {
        try { mon.reader.releaseLock(); } catch {}
        try { await mon.port.close(); } catch {}
        conEl.textContent += "--- console closed ---\n";
      }
      mon = null; refreshButtons();
    }
  };
  $("btnMonReset").onclick = async () => {
    if (!mon) return;
    // USB-Serial/JTAG reset: RTS pulse with DTR low.
    await mon.port.setSignals({ dataTerminalReady: false, requestToSend: true });
    await new Promise((r) => setTimeout(r, 100));
    await mon.port.setSignals({ dataTerminalReady: false, requestToSend: false });
    conEl.textContent += "\n--- reset ---\n";
  };

  window.addEventListener("beforeunload", (e) => { if (busy) { e.preventDefault(); e.returnValue = ""; } });
  refreshButtons();
}
