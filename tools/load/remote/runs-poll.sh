#!/usr/bin/env bash
# On the test machine, once up.sh runs on the server: the runs of MP-163 against the load server
# on the VM (docs/load-test.md, "Cloudflare's limit of WebSockets"). All 2000 users try the
# WebSocket from this machine's one address; the ones Cloudflare refuses poll GET /api/events.
#
#   bash tools/load/remote/runs-poll.sh "<the VM, for the results>" [target, default https://load.vu.place]
#
# 1. live --poll over IPv4, twice: where Cloudflare's limit falls this time, and whether it lets
#    the polling users through (about 200 requests a second from the same address).
# 2. If this machine has an IPv6 address of its own (on eduroam, maybe; not at home), live
#    --poll once more over IPv6: is the limit the same for one IPv6 address?
#
# DURATION (default 3m) shortens the runs for a rehearsal. Between runs the pause the cooldown
# needs. A run whose thresholds are crossed does not stop the others; the list at the end says
# which ones were. Ctrl-C stops the run in progress and the rest.
set -uo pipefail

MACHINE="${1:?Usage: bash $0 \"<the VM>\" [target]}"
TARGET="${2:-https://load.vu.place}"
DURATION="${DURATION:-3m}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
PAUSE_S=65
trap 'echo; echo "Stopped."; exit 130' INT

# The address Cloudflare sees over one family, or nothing. curl -6 on macOS may still connect
# over IPv4 (to ::ffff:<IPv4>), so an "IPv6" answer without a colon does not count.
address() {
  local ip
  ip="$(curl "-$1" -fs --max-time 5 https://vu.place/cdn-cgi/trace | sed -n 's/^ip=//p' || true)"
  if [[ $1 == 6 && $ip != *:* ]] || [[ $1 == 4 && $ip == *:* ]]; then ip=''; fi
  echo "$ip"
}

code="$(curl -4 -s -o /dev/null -w '%{http_code}' --max-time 10 "$TARGET/health" || true)"
[[ $code == 200 ]] || { echo "$TARGET/health answers ${code:-nothing} over IPv4, not 200: is up.sh done, for this address?"; exit 1; }
V4="$(address 4)"
V6="$(address 6)"
echo "This machine to Cloudflare: IPv4 ${V4:-none}, IPv6 ${V6:-none}"
if [[ -n $V6 ]]; then
  code="$(curl -6 -s -o /dev/null -w '%{http_code}' --max-time 10 "$TARGET/health" || true)"
  if [[ $code != 200 ]]; then
    echo "Over IPv6 $TARGET/health answers ${code:-nothing}: the IPv6 run is skipped (up.sh without this /64?)"
    V6=''
  fi
fi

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

run live --poll --ip 4 --duration "$DURATION"
pause
run live --poll --ip 4 --duration "$DURATION"
if [[ -n $V6 ]]; then
  pause
  run live --poll --ip 6 --duration "$DURATION"
fi

echo
echo "=== Done, results in data/load/results/*-remote:"
printf '  %s\n' "${summary[@]}"
