# Regenerates firmware/manifest.json from the .bin files. Run after every rebuild.
import hashlib, json, os, sys, datetime
d = os.path.join(os.path.dirname(os.path.abspath(__file__)), "firmware")
def info(name, off):
    b = open(os.path.join(d, name), "rb").read()
    return {"file": name, "size": len(b), "sha256": hashlib.sha256(b).hexdigest(), "offset": off}
m = {
    "name": "Cardputer ADV dual-boot: Flipper (ota_0) + Bruce (ota_1), no SD, Hydra CC1101+NRF24, IR remotes preloaded",
    "version": sys.argv[1] if len(sys.argv) > 1 else "3.14-adv-dualboot",
    "channel": "final",
    "built": datetime.date.today().isoformat(),
    "chip": "ESP32-S3",
    "full": info("full.bin", 0),
    "flipper": info("flipper.bin", 0x20000),
    "bruce": info("bruce.bin", 0x2C0000),
    "flipperFs": info("flipper-storage.bin", 0x680000),
    "bruceFs": info("bruce-storage.bin", 0x780000),
}
json.dump(m, open(os.path.join(d, "manifest.json"), "w"), indent=2)
print(json.dumps(m, indent=2))
