import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import * as L from "../lib.js";
const full = new Uint8Array(readFileSync(process.argv[2]));
const app = new Uint8Array(readFileSync(process.argv[3]));
let n = 0; const t = (name, f) => { f(); n++; console.log("ok", name); };

t("otadata from real build selects ota_0", () => assert.equal(L.readOtadata(full.subarray(0xE000, 0x10000)), 0));
t("makeOtadata(0) byte-identical to the IDF boot_app0", () => assert.deepEqual(L.makeOtadata(0), full.subarray(0xE000, 0x10000)));
t("makeOtadata(1) selects slot B", () => assert.equal(L.readOtadata(L.makeOtadata(1)), 1));
t("blank otadata -> null (bootloader falls back to ota_0)", () => assert.equal(L.readOtadata(L.blankOtadata()), null));
t("crc32le matches zlib.crc32(x, 0xFFFFFFFF)", () => assert.equal(L.crc32le(new Uint8Array([1,0,0,0])), 0x4743989a));
t("partition table parsed", () => {
  const p = L.parsePartitions(full.subarray(0x8000, 0x9000)).map(x => [x.label, x.offset, x.size]);
  assert.deepEqual(p.slice(2, 5), [["app0", 0x10000, 0x440000], ["app1", 0x450000, 0x280000], ["spiffs", 0x6D0000, 0x120000]]);
});
t("inspectApp reads Bruce app desc", () => {
  const i = L.inspectApp(app); assert.ok(i.ok); assert.equal(i.chipId, 9); console.log("   ", i.project, i.version, i.idf);
});
t("Bruce (3.9 MB) is rejected for slot B as too big", () => { const r = L.prepareSlotB(app); assert.equal(r.ok, false); assert.match(r.error, /slot B holds/); });
t("merged image -> app extracted", () => {
  const small = new Uint8Array(0x10000 + 0x1000).fill(0xff); small.set(full.subarray(0, 0x10000)); small.set(app.subarray(0, 0x1000), 0x10000);
  const r = L.prepareSlotB(small); assert.ok(r.ok, r.error); assert.match(r.note, /0x10000/);
});
t("wrong chip rejected", () => { const x = app.slice(0, 0x2000); x[12] = 0; assert.match(L.prepareSlotB(x).error, /not ESP32-S3/); });
t("garbage rejected", () => assert.equal(L.prepareSlotB(new Uint8Array(1000)).ok, false));
t("md5 matches node crypto", () => {
  for (const d of [new Uint8Array(0), new TextEncoder().encode("abc"), app.subarray(0, 100003)])
    assert.equal(L.md5hex(d), createHash("md5").update(d).digest("hex"));
});
console.log(n, "tests passed");
