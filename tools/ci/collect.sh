#!/usr/bin/env bash
# Puts the results of the build job into out/. Missing files are fine: then that step failed.
set -uo pipefail
apps=android/app/build/outputs/apk
tools=$(ls -d "$ANDROID_HOME"/build-tools/3[45]* | sort -V | tail -1)
mkdir -p "$GOLOCAL_OUT/apk" "$GOLOCAL_OUT/reports" test-apks
if [ -f "$apps/release/app-release.apk" ]; then
  apk="$GOLOCAL_OUT/apk/GoLocal-1.0.$GITHUB_RUN_NUMBER.apk"
  cp "$apps/release/app-release.apk" "$apk"
  "$tools/apksigner" verify --print-certs "$apk" > "$GOLOCAL_OUT/apk/signature.txt" 2>&1
  "$tools/aapt2" dump badging "$apk" > "$GOLOCAL_OUT/apk/badging.txt" 2>&1
  (cd "$GOLOCAL_OUT/apk" && sha256sum ./*.apk > sha256.txt)
fi
cp -R android/app/build/reports/tests "$GOLOCAL_OUT/reports/kotlin" 2>/dev/null
cp -R android/app/build/test-results "$GOLOCAL_OUT/reports/kotlin-xml" 2>/dev/null
cp web/src/core/seed.json "$GOLOCAL_OUT/seed.json" 2>/dev/null
cp "$apps/debug/app-debug.apk" "$apps/androidTest/debug/app-debug-androidTest.apk" test-apks/ 2>/dev/null
if [ -f test-apks/app-debug.apk ] && [ -f test-apks/app-debug-androidTest.apk ]; then echo "ready=yes" >> "$GITHUB_OUTPUT"; fi
exit 0
