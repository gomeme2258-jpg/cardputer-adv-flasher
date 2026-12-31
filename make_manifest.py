# Regenerates firmware/manifest.json from the .bin files. Run after every rebuild.
import hashlib, json, os, sys, datetime
d = os.path.join(os.path.dirname(os.path.abspath(__file__)), "firmware")
def info(name):
    b = open(os.path.join(d, name), "rb").read()
    return {"file": name, "size": len(b), "sha256": hashlib.sha256(b).hexdigest()}
m = {
    "name": "Bruce 1.16 - Cardputer ADV dual-boot (no SD, CC1101 + NRF24)",
    "version": sys.argv[1] if len(sys.argv) > 1 else "1.16-adv-dualboot",
    "built": datetime.date.today().isoformat(),
    "chip": "ESP32-S3",
    "full": {**info("full.bin"), "offset": 0},
    "bruce": {**info("bruce.bin"), "offset": 0x10000},
}
json.dump(m, open(os.path.join(d, "manifest.json"), "w"), indent=2)
print(json.dumps(m, indent=2))
