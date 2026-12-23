#!/usr/bin/env bash
# Puts out/ on the branch build-output of this repository, always as one single commit without history.
# This is the only place where the results can be read, so it also runs when the build failed.
#   publish.sh "<note>"
set -euo pipefail
cd "$GOLOCAL_OUT"
touch summary.txt

if awk '/^FAILED/ && !/\(may fail\)/ { bad = 1 } END { exit !bad }' summary.txt; then status="FAILED"; else status="${1:-OK}"; fi
{
  echo "$status"
  echo "build 2.0.$GITHUB_RUN_NUMBER of commit $GITHUB_SHA, $(TZ=Asia/Kolkata date '+%Y-%m-%d %H:%M') India time"
  echo "$GITHUB_SERVER_URL/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID"
  echo
  cat summary.txt
} > STATUS.txt
for log in logs/*.log; do
  if [ -f "$log" ]; then printf '\n===== %s =====\n' "$(basename "$log" .log)"; cat "$log"; fi
done > build-log.txt

# Belt and braces: GitHub hides secrets in its own log view, but not in our files.
for secret in "${GITHUB_TOKEN:-}" "${KEYSTORE_PASSWORD:-}" "${KEYSTORE_B64:-}"; do
  if [ "${#secret}" -ge 6 ]; then
    { grep -rIlF -- "$secret" . || true; } | while read -r file; do
      SECRET=$secret perl -pi -e 's/\Q$ENV{SECRET}\E/***/g' "$file"
    done
  fi
done
# GitHub refuses files over 100 MB.
find . -type f -size +90M -print -delete

work=$(mktemp -d)
cp -R . "$work/"
cd "$work"
git init -q -b build-output
git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
git add -A -f
git commit -q -m "Build 2.0.$GITHUB_RUN_NUMBER of ${GITHUB_SHA:0:7}: $status"

# The token goes in through the environment, so it is in no command line and in no error message.
export GIT_CONFIG_COUNT=1
export GIT_CONFIG_KEY_0="http.$GITHUB_SERVER_URL/.extraheader"
GIT_CONFIG_VALUE_0="AUTHORIZATION: basic $(printf 'x-access-token:%s' "$GITHUB_TOKEN" | base64 -w0)"
export GIT_CONFIG_VALUE_0
for wait in 5 15 30 0; do
  if git push -q --force "$GITHUB_SERVER_URL/$GITHUB_REPOSITORY.git" HEAD:refs/heads/build-output; then
    echo "Results are on the branch build-output: $status"
    exit 0
  fi
  sleep "$wait"
done
echo "The results could not be pushed"
exit 1
