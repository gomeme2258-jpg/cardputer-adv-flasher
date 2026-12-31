// Pure helpers (no DOM, no serial) so they can be unit-tested in Node.

export const LAYOUT = {
  flashSize: 8 * 1024 * 1024,
  otadata: { offset: 0xE000, size: 0x2000 },
  // ota_0 = Flipper (default, owns the boot menu), ota_1 = Bruce. otadata slot 0 -> Flipper, 1 -> Bruce.
  flipper: { offset: 0x20000, size: 0x2A0000 },
  bruce: { offset: 0x2C0000, size: 0x3C0000 },
  flipperFs: { offset: 0x680000, size: 0x100000 }, // plain FAT (no WL, zero-heap driver): Flipper /ext (IR remotes)
  bruceFs: { offset: 0x780000, size: 0x70000 },   // LittleFS: Bruce (/BruceIR)
};
export const SLOT = { flipper: 0, bruce: 1 };

export const CHIP_ID_ESP32S3 = 9;

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

// Same result as esp_rom_crc32_le(UINT32_MAX, buf, len) used by the ESP-IDF bootloader.
export function crc32le(bytes) {
  let c = 0;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

// otadata sector pair that makes the bootloader start ota_<slot> (0 = Bruce, 1 = slot B).
export function makeOtadata(slot) {
  const buf = new Uint8Array(LAYOUT.otadata.size).fill(0xff);
  const seq = slot + 1; // bootloader boots ota_[(seq - 1) % 2]
  const dv = new DataView(buf.buffer);
  dv.setUint32(0, seq, true);
  dv.setUint32(28, crc32le(buf.subarray(0, 4)), true);
  dv.setUint32(0x1000, 0, true); // second sector: seq 0 = unused, same as IDF's boot_app0.bin
  return buf;
}

export function blankOtadata() {
  return new Uint8Array(LAYOUT.otadata.size).fill(0xff);
}

// Which slot does this otadata select? null = blank/invalid (bootloader falls back to ota_0).
export function readOtadata(buf) {
  let best = null;
  for (const off of [0, 0x1000]) {
    const dv = new DataView(buf.buffer, buf.byteOffset + off, 32);
    const seq = dv.getUint32(0, true);
    const crc = dv.getUint32(28, true);
    if (seq === 0xFFFFFFFF || seq === 0) continue;
    if (crc32le(buf.subarray(off, off + 4)) !== crc) continue;
    if (best === null || seq > best) best = seq;
  }
  return best === null ? null : (best - 1) % 2;
}

const cstr = (b) => {
  const z = b.indexOf(0);
  return new TextDecoder().decode(z < 0 ? b : b.subarray(0, z));
};

// Inspect an ESP app image. Returns {ok, error?, chipId, project, version, idf}.
export function inspectApp(img) {
  if (img.length < 0x120 || img[0] !== 0xE9) return { ok: false, error: "Not an ESP32 app image (no 0xE9 header)." };
  const dv = new DataView(img.buffer, img.byteOffset, img.byteLength);
  const chipId = dv.getUint16(12, true);
  const info = { ok: true, chipId, project: "", version: "", idf: "" };
  if (dv.getUint32(32, true) === 0xABCD5432) {
    info.version = cstr(img.subarray(48, 80));
    info.project = cstr(img.subarray(80, 112));
    info.idf = cstr(img.subarray(144, 176));
  }
  if (chipId !== CHIP_ID_ESP32S3) {
    return { ...info, ok: false, error: `Built for chip id ${chipId}, not ESP32-S3 (id 9).` };
  }
  return info;
}

// Parse an ESP partition table (at 0x8000 in a merged image).
export function parsePartitions(tbl) {
  const parts = [];
  const dv = new DataView(tbl.buffer, tbl.byteOffset, tbl.byteLength);
  for (let o = 0; o + 32 <= tbl.length; o += 32) {
    if (tbl[o] !== 0xAA || tbl[o + 1] !== 0x50) break;
    parts.push({
      type: tbl[o + 2],
      subtype: tbl[o + 3],
      offset: dv.getUint32(o + 4, true),
      size: dv.getUint32(o + 8, true),
      label: cstr(tbl.subarray(o + 12, o + 28)),
    });
  }
  return parts;
}

function trimFF(b) {
  let end = b.length;
  while (end > 0 && b[end - 1] === 0xff) end--;
  return b.subarray(0, (end + 3) & ~3);
}

// Accepts a plain app .bin or a merged "flash at 0x0" image and returns the app to put in a slot.
export function prepareApp(file, maxSize) {
  let app = file;
  let note = "App image";
  const merged = file.length > 0x8020 && file[0] === 0xE9 && file[0x8000] === 0xAA && file[0x8001] === 0x50;
  if (merged) {
    const parts = parsePartitions(file.subarray(0x8000, 0x9000));
    const firstApp = parts.filter((p) => p.type === 0).sort((a, b) => a.offset - b.offset)[0];
    if (!firstApp) return { ok: false, error: "Merged image has no app partition." };
    if (firstApp.offset >= file.length) return { ok: false, error: "Merged image ends before its app partition." };
    app = trimFF(file.subarray(firstApp.offset, Math.min(file.length, firstApp.offset + firstApp.size)));
    note = `Merged image: took the app from 0x${firstApp.offset.toString(16)}`;
  }
  const info = inspectApp(app);
  if (!info.ok) return info;
  if (maxSize && app.length > maxSize) {
    return { ...info, ok: false, error: `App is ${fmtSize(app.length)}; slot holds ${fmtSize(maxSize)}.` };
  }
  return { ...info, ok: true, data: app, note };
}

export function fmtSize(n) {
  return n >= 1048576 ? (n / 1048576).toFixed(2) + " MB" : (n / 1024).toFixed(0) + " KB";
}

// Minimal MD5 (used for esptool-js write verification).
export function md5hex(data) {
  const K = new Uint32Array(64), S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
  for (let i = 0; i < 64; i++) K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) >>> 0;
  const len = data.length, padLen = ((len + 8) >>> 6 << 6) + 64;
  const m = new Uint8Array(padLen);
  m.set(data);
  m[len] = 0x80;
  const dv = new DataView(m.buffer);
  dv.setUint32(padLen - 8, (len * 8) >>> 0, true);
  dv.setUint32(padLen - 4, Math.floor(len / 0x20000000), true);
  let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
  const M = new Uint32Array(16);
  for (let off = 0; off < padLen; off += 64) {
    for (let i = 0; i < 16; i++) M[i] = dv.getUint32(off + i * 4, true);
    let A = a0, B = b0, C = c0, D = d0;
    for (let i = 0; i < 64; i++) {
      let F, g;
      if (i < 16) { F = (B & C) | (~B & D); g = i; }
      else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16; }
      else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; }
      else { F = C ^ (B | ~D); g = (7 * i) % 16; }
      const s = S[(i >> 4) * 4 + (i & 3)];
      F = (F + A + K[i] + M[g]) >>> 0;
      A = D; D = C; C = B;
      B = (B + ((F << s) | (F >>> (32 - s)))) >>> 0;
    }
    a0 = (a0 + A) >>> 0; b0 = (b0 + B) >>> 0; c0 = (c0 + C) >>> 0; d0 = (d0 + D) >>> 0;
  }
  return [a0, b0, c0, d0].map((x) => [0, 8, 16, 24].map((s) => ((x >>> s) & 255).toString(16).padStart(2, "0")).join("")).join("");
}
