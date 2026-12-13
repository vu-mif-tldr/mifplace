#!/usr/bin/env bash
# On the test machine, once up.sh runs on the server: every scenario against the load server on
# the VM, one after another, with the pauses the cooldown needs (docs/load-test.md, "On the VM").
#
#   bash tools/load/remote/runs.sh "<the VM, for the results>" [target, default https://load.vu.place]
#
# A run that places pixels starts at least 65 s after the previous one that placed pixels ended,
# or its first pixels would meet the cooldown of the users that run left. A run whose thresholds
# are crossed does not stop the others; the list at the end says which ones were.
# Ctrl-C stops the run in progress and the rest.
set -uo pipefail

MACHINE="${1:?Usage: bash $0 \"<the VM>\" [target]}"
TARGET="${2:-https://load.vu.place}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
PAUSE_S=65
trap 'echo; echo "Stopped."; exit 130' INT

code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 "$TARGET/health" || true)"
[[ $code == 200 ]] || { echo "$TARGET/health answers ${code:-nothing}, not 200: is up.sh done?"; exit 1; }

summary=()
run() {
  echo
  echo "=== $(date '+%H:%M:%S') $*"
  (cd "$ROOT" && npm run --silent load -w tools -- "$@" --target "$TARGET" --machine "$MACHINE")
  local status=$?
  summary+=("$([[ $status == 0 ]] && echo "ok     " || echo "exit $status") $*")
}
pause() {
  echo
  echo "=== pause of $PAUSE_S s for the cooldown"
  sleep "$PAUSE_S"
}

run startup
run live --users 50 --delivery-p95 1000 --duration 2m # MP-88
run spike # places no pixels: no pause before it
pause
run steady --duration 3m
pause
run steady --share 0.2 --duration 3m
pause
run live --duration 3m

echo
echo "=== Done, results in data/load/results/*-remote:"
printf '  %s\n' "${summary[@]}"
