import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import * as L from "../lib.js";
const full = new Uint8Array(readFileSync(process.argv[2]));
const flip = new Uint8Array(readFileSync(process.argv[3]));
const bruce = new Uint8Array(readFileSync(process.argv[4]));
const ffs = new Uint8Array(readFileSync(process.argv[5]));
const bfs = new Uint8Array(readFileSync(process.argv[6]));
let n = 0; const t = (name, f) => { f(); n++; console.log("ok", name); };

t("blank otadata boots ota_0 Flipper", () => assert.equal(L.readOtadata(full.subarray(0xE000, 0x10000)), null));
t("makeOtadata(0) selects Flipper", () => assert.equal(L.readOtadata(L.makeOtadata(0)), 0));
t("makeOtadata(1) selects Bruce", () => assert.equal(L.readOtadata(L.makeOtadata(1)), 1));
t("makeOtadata byte-valid CRC", () => assert.equal(L.crc32le(new Uint8Array([1,0,0,0])), 0x4743989a));
t("partition table: ota_0/ota_1/spiffs", () => {
  const p = L.parsePartitions(full.subarray(0x8000, 0x9000)).map(x => [x.label, x.offset, x.size]);
  assert.deepEqual(p.filter(x=>["ota_0","ota_1","spiffs","storage"].includes(x[0])),
    [["ota_0",0x20000,0x2A0000],["ota_1",0x2C0000,0x3C0000],["storage",0x680000,0x100000],["spiffs",0x780000,0x70000]]);
  for (const [k, lbl] of [["flipper","ota_0"],["bruce","ota_1"],["flipperFs","storage"],["bruceFs","spiffs"]]) {
    const e = p.find(x => x[0] === lbl); assert.deepEqual([L.LAYOUT[k].offset, L.LAYOUT[k].size], [e[1], e[2]], k);
  }
});
t("merged image: Flipper at 0x20000, ESP32-S3", () => {
  const i = L.inspectApp(full.subarray(0x20000)); assert.ok(i.ok); assert.equal(i.chipId, 9); console.log("   flipper", i.project, i.version);
});
t("merged image: Bruce at 0x2C0000, ESP32-S3", () => {
  const i = L.inspectApp(full.subarray(0x2C0000)); assert.ok(i.ok); assert.equal(i.chipId, 9); console.log("   bruce", i.project, i.version);
});
t("Flipper app fits its slot", () => { const r = L.prepareApp(flip, L.LAYOUT.flipper.size); assert.ok(r.ok, r.error); });
t("Bruce app fits its slot", () => { const r = L.prepareApp(bruce, L.LAYOUT.bruce.size); assert.ok(r.ok, r.error); });
t("oversized app rejected", () => { assert.match(L.prepareApp(flip, 1024).error, /slot holds/); });
t("wrong chip rejected", () => { const x = flip.slice(0, 0x2000); x[12] = 0; assert.match(L.prepareApp(x, 0x340000).error, /not ESP32-S3/); });
t("merged image extracted for slot write", () => { const r = L.prepareApp(full, L.LAYOUT.flipper.size); assert.ok(r.ok, r.error); assert.match(r.note, /0x20000/); });
t("md5 matches node crypto", () => {
  for (const d of [new Uint8Array(0), new TextEncoder().encode("abc"), bruce.subarray(0, 100003)])
    assert.equal(L.md5hex(d), createHash("md5").update(d).digest("hex"));
});
t("full image carries both storage images byte-exact", () => {
  assert.deepEqual(full.subarray(0x680000, 0x680000 + ffs.length), ffs);
  assert.deepEqual(full.subarray(0x780000, 0x780000 + bfs.length), bfs);
  assert.equal(ffs.length, L.LAYOUT.flipperFs.size); assert.equal(bfs.length, L.LAYOUT.bruceFs.size);
});
t("Flipper storage: plain FAT volume (boot sector at 0, 4096 B sectors, 0x55AA)", () => {
  // No wear-levelling layer: the firmware reads this partition directly (zero heap).
  assert.equal(ffs[510], 0x55); assert.equal(ffs[511], 0xAA);
  assert.equal(ffs[11] | (ffs[12] << 8), 4096);
});
t("partition table has u2fkeys (Flipper U2F key store)", () => {
  const p = L.parsePartitions(full.subarray(0x8000, 0x9000)).find((x) => x.label === "u2fkeys");
  assert.ok(p && p.offset === 0x11000 && p.size === 0x4000, "u2fkeys @0x11000 16K");
});
t("Bruce storage: LittleFS superblock with /BruceIR files", () => {
  const txt = new TextDecoder("latin1").decode(bfs);
  assert.ok(txt.slice(0, 64).includes("littlefs"), "superblock magic");
  for (const f of ["BruceIR", "Universal_IR_Range_Optimized.ir", "Epson2_Max_Retry.ir", "Samsung_WindFree_Simple.ir"])
    assert.ok(txt.includes(f), f);
});
t("Flipper storage holds the IR names (LFN, UTF-16)", () => {
  const u16 = (s) => Buffer.from(s, "utf16le");
  const hay = Buffer.from(ffs);
  for (const s5 of ["infra", "asset", "Epson", "Unive", "Samsu"]) assert.ok(hay.includes(u16(s5)), s5);
});
console.log(n, "tests passed");
