"""Personalize the data file beside a signed Mac app in a raw HFS+ image."""
import base64
import hashlib
import json
from pathlib import Path
import re
import sys

SIZE = 8 * 1024 * 1024
SLOT = b"MQX-PRIVATE-DATA-FILE-V1\n".ljust(SIZE, b" ")


def personalize(template, destination, package):
    image = template.read_bytes()
    if image.count(SLOT) != 1 or image[-512:-508] == b"koly":
        raise ValueError("Expected one contiguous data file in a raw Mac image")
    offset = image.index(SLOT)
    payload = json.dumps(package, separators=(",", ":")).encode("ascii")
    if len(payload) > SIZE:
        raise ValueError("Team data exceeds image capacity")
    with destination.open("xb") as output:
        output.write(image[:offset])
        output.write(payload.ljust(SIZE, b" "))
        output.write(image[offset + SIZE:])
    result = destination.read_bytes()
    if (result[:offset] != image[:offset] or result[offset + SIZE:] != image[offset + SIZE:]
            or json.loads(result[offset:offset + SIZE]) != package):
        raise ValueError("Data verification failed")
    print("Verified image, signed application unchanged:", destination.name)


def private_data(resource):
    package = json.loads(resource.read_bytes())
    if not re.fullmatch("[A-F0-9]{64}", package["id"]) or not package.get("salt") or "unlock" in package or "deviceKey" in package:
        raise ValueError("Invalid team package")
    folder = Path("dist/独立站运营/历史记录")
    binding = folder / ("Team-" + package["id"]) / "tracking-import.txt"
    name, digest = binding.read_text(encoding="utf-8-sig").splitlines()
    if not re.fullmatch(r"独立站追踪表_\d{4}-\d{2}-\d{2}_更新副本\.xlsx", name):
        raise ValueError("Invalid bound workbook name")
    book = (folder / name).read_bytes()
    if hashlib.sha256(book).hexdigest().upper() != digest:
        raise ValueError("Bound workbook hash mismatch")
    # This file is available only on the private packaging machine.
    passwords = Path("src/team-passwords.json").read_text(encoding="utf-8-sig")
    config = json.loads(passwords)
    if not config.get("admin") or not config.get("fallback") or not config.get("passwords"):
        raise ValueError("Incomplete team login configuration")
    package["teamPasswords"] = passwords
    return {"teamPackage": package, "trackingImport": {
        "name": name, "workbook": base64.b64encode(book).decode("ascii")}}


if __name__ == "__main__":
    mode, *paths = sys.argv[1:]
    if mode == "slot":
        Path(paths[0]).write_bytes(SLOT)
    elif mode == "test":
        personalize(Path(paths[0]), Path(paths[1]), {
            "teamPackage": {"salt": "AAAAAAAAAAAAAAAAAAAAAA==", "iv": "AAAAAAAAAAAAAAAA",
                            "teamPasswords": json.dumps({"startMonth": "2027-01",
                                                         "admin": "fixture-admin", "fallback": "fixture",
                                                         "passwords": [{"month": "2027-01",
                                                                        "password": "fixture"}]}),
                            "box": "AAAAAAAAAAAAAAAAAAAAAAA="},
            "trackingImport": {"name": "test.xlsx", "workbook": "dGVzdA=="}})
    elif mode == "team":
        personalize(Path(paths[0]), Path(paths[1]), private_data(Path(paths[2])))
    else:
        raise ValueError("Unknown mode")
