#!/usr/bin/env bash
# Puts the tested app on the branch "release" of this repository, as one single commit without history:
#   GoLocal.apk    the app
#   latest.json    what the installed app reads when he taps "Check for update" (logic/Update.kt)
# Runs only after all tests are green. The texts in latest.json come from tools/ci/notes.json.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
version="2.0.$GITHUB_RUN_NUMBER"
apk="$GOLOCAL_OUT/apk/GoLocal-$version.apk"
[ -f "$apk" ] || { echo "$apk is missing"; exit 1; }

# With another key the phone refuses the update, and he would have to uninstall and lose his trips. So better no
# release at all. After a wanted change of the key, write its new fingerprint into signing-fingerprint.txt.
want=$(tr -d ' \r\n' < "$here/signing-fingerprint.txt")
found=$(sed -n 's/.*certificate SHA-256 digest: *//p' "$GOLOCAL_OUT/apk/signature.txt" | head -1 | tr -d ' \r\n')
if [ "$found" != "$want" ]; then
  echo "NOT RELEASED: the app is signed with the key $found, but the app on his phone has $want"
  exit 1
fi

work=$(mktemp -d)
cp "$apk" "$work/GoLocal.apk"
python3 "$here/latest_json.py" "$work/GoLocal.apk" "$here/notes.json" "$version" "$GITHUB_RUN_NUMBER" \
  "https://raw.githubusercontent.com/$GITHUB_REPOSITORY/release/GoLocal.apk" > "$work/latest.json"
cat "$work/latest.json"

cd "$work"
git init -q -b release
git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
# The token goes in through the environment, so it is in no command line and in no error message.
export GIT_CONFIG_COUNT=1
export GIT_CONFIG_KEY_0="http.$GITHUB_SERVER_URL/.extraheader"
GIT_CONFIG_VALUE_0="AUTHORIZATION: basic $(printf 'x-access-token:%s' "$GITHUB_TOKEN" | base64 -w0)"
export GIT_CONFIG_VALUE_0
remote="$GITHUB_SERVER_URL/$GITHUB_REPOSITORY.git"

# An old run that is started again must not take a newer version away.
if git fetch -q --depth 1 "$remote" release 2>/dev/null; then
  now=$(git show FETCH_HEAD:latest.json | python3 -c 'import json, sys; print(json.load(sys.stdin)["versionCode"])' || echo 0)
  if [ "$now" -gt "$GITHUB_RUN_NUMBER" ]; then
    echo "Version $now is released already"
    exit 0
  fi
fi

git add -A -f
git commit -q -m "GoLocal $version"
for wait in 5 15 30 0; do
  if git push -q --force "$remote" HEAD:refs/heads/release; then
    echo "GoLocal $version is on the branch release"
    exit 0
  fi
  sleep "$wait"
done
echo "The release could not be pushed"
exit 1
