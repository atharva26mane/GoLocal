#!/usr/bin/env bash
# Gets the key that signs the app and tells Gradle where it is (see the comment in android/app/build.gradle.kts).
# Prints nothing secret.
set -euo pipefail
cached="$HOME/.golocal-signing/golocal.p12"

if [ -n "${KEYSTORE_B64:-}" ]; then
  if [ -z "${KEYSTORE_PASSWORD:-}" ]; then
    echo "The secret GOLOCAL_KEYSTORE_PASSWORD is missing"
    exit 1
  fi
  file="$RUNNER_TEMP/golocal.p12"
  printf '%s' "$KEYSTORE_B64" | base64 --decode > "$file"
  password=$KEYSTORE_PASSWORD
  alias=${KEY_ALIAS:-golocal}
  echo "::add-mask::$password"
  echo "Signing with the key from the repository secrets"
else
  # This password is no secret. The key is protected by the GitHub cache, which only this repository can read.
  file=$cached
  password=golocal-cache
  alias=golocal
  if [ -f "$file" ]; then
    echo "Signing with the key from the cache"
  else
    mkdir -p "$(dirname "$file")"
    keytool -genkeypair -keystore "$file" -storetype PKCS12 -storepass "$password" -keypass "$password" \
      -alias "$alias" -keyalg RSA -keysize 2048 -validity 10950 -dname "CN=GoLocal"
    echo "NEW KEY MADE. An app signed with an older key must be uninstalled once before this one can be installed."
  fi
fi
chmod 600 "$file"
{
  echo "GOLOCAL_KEYSTORE_FILE=$file"
  echo "GOLOCAL_KEYSTORE_PASSWORD=$password"
  echo "GOLOCAL_KEY_ALIAS=$alias"
} >> "$GITHUB_ENV"
