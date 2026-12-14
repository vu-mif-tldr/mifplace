#!/usr/bin/env bash
# On the test machine, from the repository root: builds the load server for the VM (linux/amd64)
# and copies it with up.sh and down.sh to ~/mifplace-load on the server over ssh (no sudo).
# Then prints the one command the owner runs there. docs/load-test.md, "On the VM".
#
#   bash tools/load/remote/prepare.sh [ssh host, default kosmakov.dk]
set -euo pipefail

HOST="${1:-kosmakov.dk}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
OUT="$ROOT/data/load/remote"
mkdir -p "$OUT"

echo "== Image for linux/amd64"
docker buildx build --platform linux/amd64 -f "$ROOT/tools/load/Dockerfile" \
  -t mifplace-load:remote --load "$ROOT"
docker save mifplace-load:remote | gzip > "$OUT/mifplace-load.tar.gz"
(cd "$OUT" && shasum -a 256 mifplace-load.tar.gz > mifplace-load.tar.gz.sha256)
echo "$(du -h "$OUT/mifplace-load.tar.gz" | cut -f1) $(cut -c1-16 "$OUT/mifplace-load.tar.gz.sha256")…"

echo "== Copy to $HOST:~/mifplace-load"
ssh "$HOST" 'mkdir -p ~/mifplace-load'
scp -q "$OUT/mifplace-load.tar.gz" "$OUT/mifplace-load.tar.gz.sha256" \
  "$ROOT/tools/load/remote/up.sh" "$ROOT/tools/load/remote/down.sh" "$HOST:mifplace-load/"

# The addresses Cloudflare sees for this machine, over IPv4 and IPv6 (an IPv6 address as its /64:
# the machine may change it): the only ones Caddy will let through
IPS=()
for family in -4 -6; do
  ip="$(curl "$family" -fs --max-time 5 https://vu.place/cdn-cgi/trace | sed -n 's/^ip=//p' || true)"
  [[ -z $ip ]] && continue
  if [[ $ip == *:* ]]; then
    ip="$(python3 -c 'import ipaddress,sys; print(ipaddress.ip_network(sys.argv[1] + "/64", strict=False))' "$ip")"
  fi
  [[ " ${IPS[*]-} " == *" $ip "* ]] || IPS+=("$ip")
done
[[ ${#IPS[@]} -gt 0 ]] || { echo "Could not learn this machine's address from https://vu.place/cdn-cgi/trace"; exit 1; }
echo
echo "Ready. On the server (ssh $HOST):"
echo
echo "  sudo bash ~/mifplace-load/up.sh ${IPS[*]}"
