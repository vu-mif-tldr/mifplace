#!/usr/bin/env bash
# On the test machine, after the owner ran down.sh on the server: deletes the copied files there
# (they are dk's, no sudo) and checks from outside that nothing of the test is left.
# The DNS record load.vu.place is deleted in Cloudflare separately (docs/load-test.md).
#
#   bash tools/load/remote/cleanup.sh [ssh host, default kosmakov.dk]
set -euo pipefail

HOST="${1:-kosmakov.dk}"

ssh "$HOST" 'rm -rf ~/mifplace-load && echo "~/mifplace-load deleted"'
ssh "$HOST" 'grep -c "load.vu.place" /etc/caddy/Caddyfile || true' |
  sed 's/^/load.vu.place lines in the Caddyfile: /'
ssh "$HOST" 'ls /etc/caddy/Caddyfile.before-mifplace-load 2>/dev/null || echo "no Caddyfile copy left"'
curl -fs -o /dev/null -w 'https://vu.place/health: %{http_code}\n' https://vu.place/health
code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 https://load.vu.place/health || true)"
echo "https://load.vu.place/health: ${code:-no answer} (expected: no answer, or 5xx/403 while the DNS record still exists)"
