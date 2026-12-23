"""Turns the raw output of "am instrument -r" into one readable line per test. Exit code 1 when something failed."""
import re
import sys

text = open(sys.argv[1], encoding="utf-8", errors="replace").read()
names = {"0": "OK", "-1": "ERROR", "-2": "FAILED", "-3": "IGNORED", "-4": "SKIPPED"}
results, fields, key = [], {}, None
for line in text.splitlines():
    code = re.match(r"INSTRUMENTATION_STATUS_CODE: (-?\d+)", line)
    status = re.match(r"INSTRUMENTATION_STATUS: (\w+)=(.*)", line)
    if code:
        if code.group(1) != "1":  # 1 = "test starts"
            results.append((names.get(code.group(1), code.group(1)), fields.get("test", "?"), fields.get("stack", "")))
        fields, key = {}, None
    elif status:
        key = status.group(1)
        fields[key] = status.group(2)
    elif line.startswith("INSTRUMENTATION_"):
        key = None
    elif key:
        fields[key] += "\n" + line

for word, test, stack in results:
    print(f"{word:8}{test}")
    if stack and word != "OK":
        print("        " + "\n        ".join(stack.strip().splitlines()[:12]))
finished = "INSTRUMENTATION_CODE: -1" in text
if not finished:
    print("The test run did not finish (the app crashed or the time was up). See instrument.txt and logcat.txt")
bad = [r for r in results if r[0] in ("FAILED", "ERROR")]
print(f"{len(results)} tests, {len(bad)} failed, {len([r for r in results if r[0] == 'SKIPPED'])} skipped")
sys.exit(1 if bad or not finished or not results else 0)
