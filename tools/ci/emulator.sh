#!/usr/bin/env bash
# Runs on the emulator of the build machine: first PhoneTest.kt inside the app, then one real alarm with the app closed.
# Everything it sees goes to device-<api>.
set -uo pipefail
app=com.badshah.golocal
api=${GOLOCAL_API:-34}
# "--soft" on a system that may fail, see run.sh
soft=${GOLOCAL_SOFT:-}
dir="$GOLOCAL_OUT/device-$api"
mkdir -p "$dir"

adb wait-for-device
# The size of his phone (Galaxy S23): 360 x 780 dp.
adb shell wm size 1080x2340
adb shell wm density 480
adb logcat -G 8M
adb logcat -c
adb logcat -v time > "$dir/logcat.txt" 2>/dev/null &
logcat=$!

tests() {
  adb install -r -t -g test-apks/app-debug.apk || return 1
  adb install -r -t -g test-apks/app-debug-androidTest.apk || return 1
  timeout 1200 adb shell am instrument -w -r "$app.test/androidx.test.runner.AndroidJUnitRunner" > "$dir/instrument.txt" 2>&1
  adb exec-out run-as "$app" tar -cf - -C files ci kv 2>/dev/null | tar -xf - -C "$dir" || echo "The files of the test could not be copied"
  python3 tools/ci/instrument_report.py "$dir/instrument.txt"
}

# The whole way once for real: the app sets its alarm, the app is closed, the clock moves to one minute before the
# alarm, Android rings it, and the notification must be there.
real_alarm() {
  adb root
  sleep 4
  adb wait-for-device
  adb shell settings put global auto_time 0
  adb shell am start -W -n "$app/.MainActivity"
  sleep 15
  adb shell input keyevent KEYCODE_HOME
  sleep 3
  adb shell am kill "$app"
  local alarms zone moment
  alarms=$(adb exec-out run-as "$app" cat files/kv/alarms.json)
  zone=$(adb shell getprop persist.sys.timezone | tr -d '\r')
  echo "Alarms: $alarms, time zone $zone"
  moment=$(python3 -c '
import datetime, json, sys, zoneinfo
leave = json.loads(sys.argv[1])["leave"]
print(int(datetime.datetime.fromisoformat(leave).replace(tzinfo=zoneinfo.ZoneInfo(sys.argv[2])).timestamp()) - 60)' "$alarms" "$zone") || return 1
  adb shell date "@$moment"
  sleep 90
  adb shell date
  adb shell dumpsys notification --noredact > "$dir/real-alarm.txt"
  adb shell cmd statusbar expand-notifications
  sleep 2
  adb exec-out screencap -p > "$dir/real-alarm.png"
  adb exec-out run-as "$app" cat files/kv/wakes.json > "$dir/real-wakes.json"
  echo "Wake-ups: $(cat "$dir/real-wakes.json")"
  if ! grep -q "Leave home now" "$dir/real-alarm.txt"; then
    echo "NO leave-home notification after the alarm time"
    return 1
  fi
  echo "The alarm rang with the app closed"
  if ! grep -q "id=50" "$dir/real-alarm.txt"; then
    echo "NO step on the lock screen"
    return 1
  fi
  echo "The current step is on the lock screen"
}

export -f tests real_alarm
export app dir
result=0
# shellcheck disable=SC2086  # $soft is one word or nothing
bash tools/ci/run.sh $soft "emulator-$api-tests" bash -c tests || result=1
# shellcheck disable=SC2086
bash tools/ci/run.sh $soft "emulator-$api-real-alarm" bash -c real_alarm || result=1
adb shell dumpsys package "$app" > "$dir/package.txt" 2>&1
kill "$logcat" 2>/dev/null
grep -A25 "FATAL EXCEPTION" "$dir/logcat.txt" > "$dir/crashes.txt" || rm -f "$dir/crashes.txt"
exit "$result"
