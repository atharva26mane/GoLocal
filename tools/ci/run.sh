#!/usr/bin/env bash
# Runs one step of the build, keeps everything it prints in out/logs/<name>.log and notes the result in out/summary.txt.
#   run.sh <name> <command...>          the build is not OK when this fails
#   run.sh --soft <name> <command...>   may fail, for example when the train site is down
set -uo pipefail
soft=""
if [ "$1" = "--soft" ]; then soft=" (may fail)"; shift; fi
name=$1
shift
mkdir -p "$GOLOCAL_OUT/logs"
start=$(date +%s)
echo "+ $*" > "$GOLOCAL_OUT/logs/$name.log"
"$@" 2>&1 | tee -a "$GOLOCAL_OUT/logs/$name.log"
code=${PIPESTATUS[0]}
word=OK
[ "$code" -ne 0 ] && word=FAILED
echo "$word $name$soft, exit code $code, $(($(date +%s) - start)) s" >> "$GOLOCAL_OUT/summary.txt"
[ -n "$soft" ] && exit 0
exit "$code"
