"""Writes latest.json: latest_json.py <apk> <notes.json> <versionName> <versionCode> <address of the apk>"""
import hashlib
import json
import sys

apk, notes_file, name, code, address = sys.argv[1:]
data = open(apk, "rb").read()
notes = json.load(open(notes_file, encoding="utf-8"))
if not isinstance(notes, list) or not all(isinstance(n, str) and n.strip() for n in notes):
    sys.exit("notes.json must be a list of texts")
print(json.dumps({
    "versionCode": int(code), "versionName": name, "apk": address,
    "sha256": hashlib.sha256(data).hexdigest(), "size": len(data), "notes": notes,
}, indent=2, ensure_ascii=False))
