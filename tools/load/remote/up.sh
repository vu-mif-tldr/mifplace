#!/usr/bin/env bash
# Starts the load-test server on the production VM, next to the production app, for a run of
# `npm run load -- <scenario> --target https://load.vu.place` (docs/load-test.md, "On the VM").
# The owner runs it on the server:
#
#   sudo bash ~/mifplace-load/up.sh [--ws-limit <n>] <allowed address> [<allowed address>…]
#
# --ws-limit: the load server refuses WebSockets above n with 503 (WS_MAX_CONNECTIONS, 2000
# without it), as Cloudflare does above its own limit: the users above it poll GET /api/events,
# so `live --poll` tests the polling through Cloudflare even where Cloudflare refuses nothing
# (MP-163).
#
# The addresses are the only clients Caddy lets through (the load server believes anyone who
# says "Bearer load-<n>"), as Cloudflare reports them: https://vu.place/cdn-cgi/trace, "ip=".
#
# What it changes, and down.sh in the same directory undoes:
#   1. Docker: the image mifplace-load:remote from mifplace-load.tar.gz, and the container
#      mifplace-load on 127.0.0.1:3100 (the app) and 127.0.0.1:3101 (its measurements), memory
#      limited like the production app. Its database is its own, inside the container.
#   2. /etc/caddy/Caddyfile: a site block for load.vu.place between two marker lines, after a
#      copy of the file to /etc/caddy/Caddyfile.before-mifplace-load. Caddy is reloaded only if
#      the new file validates; otherwise the copy is put back.
# The production app, its container, its volume and the vu.place block are not touched.
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CADDYFILE=/etc/caddy/Caddyfile
BACKUP=/etc/caddy/Caddyfile.before-mifplace-load
BEGIN='# >>> mifplace-load (MP-66), removed by down.sh'
END='# <<< mifplace-load'
NAME=mifplace-load
IMAGE=mifplace-load:remote

[[ $EUID -eq 0 ]] || { echo "Run it with sudo"; exit 1; }
WS_LIMIT=2000
if [[ ${1-} == --ws-limit ]]; then
  [[ ${2-} =~ ^[1-9][0-9]{0,5}$ ]] || { echo "--ws-limit takes a number of sockets"; exit 1; }
  WS_LIMIT=$2
  shift 2
fi
[[ $# -ge 1 ]] || { echo "Usage: sudo bash $0 [--ws-limit <n>] <allowed address> [...]"; exit 1; }
for ip in "$@"; do
  [[ $ip =~ ^[0-9a-fA-F:.]+(/[0-9]{1,3})?$ ]] || { echo "Not an address: $ip"; exit 1; }
done
if grep -qF "$BEGIN" "$CADDYFILE"; then
  echo "load.vu.place is already in $CADDYFILE: run down.sh first"; exit 1
fi
[[ -f $DIR/mifplace-load.tar.gz ]] || { echo "Missing $DIR/mifplace-load.tar.gz"; exit 1; }
if [[ -f $DIR/mifplace-load.tar.gz.sha256 ]]; then
  (cd "$DIR" && sha256sum -c mifplace-load.tar.gz.sha256) || exit 1
fi

echo "== 1/4 Docker image"
gunzip -c "$DIR/mifplace-load.tar.gz" | docker load
docker rm -f "$NAME" >/dev/null 2>&1 || true

echo "== 2/4 Container (seeds 2000 users and 1 000 000 events first, a few seconds)"
# Every virtual user comes through Cloudflare from the one address of the test machine, as a
# lecture hall behind one campus NAT: the limits are those of production, the signed-in
# requests count per user (MP-167).
docker run -d --name "$NAME" --restart no \
  --memory 2048m \
  -p 127.0.0.1:3100:3100 -p 127.0.0.1:3101:3101 \
  -e MIFPLACE_LOAD_TEST=1 -e NODE_ENV=production \
  -e HOST=0.0.0.0 -e PORT=3100 -e LOAD_PROBE_PORT=3101 \
  -e DB_PATH=/tmp/run.db -e LOAD_SEED=2000,1000000,128x128 \
  -e TRUST_PROXY=uniquelocal -e PIXEL_COOLDOWN_SECONDS=60 -e ALLOWED_EMAIL_DOMAINS=vu.lt \
  -e WS_MAX_CONNECTIONS="$WS_LIMIT" \
  --log-opt max-size=10m --log-opt max-file=2 \
  "$IMAGE" >/dev/null
for _ in $(seq 1 60); do
  curl -fs http://127.0.0.1:3100/health >/dev/null && break
  sleep 1
done
curl -fs http://127.0.0.1:3100/health >/dev/null || {
  echo "The load server did not come up:"; docker logs --tail 30 "$NAME"; exit 1
}
echo "Load server up: $(curl -fs http://127.0.0.1:3101/__load/startup)"

echo "== 3/4 Caddy: load.vu.place, only from $*"
cp -p "$CADDYFILE" "$BACKUP"
cat >> "$CADDYFILE" <<EOF

$BEGIN
# The MP-66 load test (docs/load-test.md): only the test machine may reach it.
load.vu.place {
	import security
	encode zstd gzip
	route {
		@outsider not client_ip $*
		respond @outsider "Not here" 403
		reverse_proxy /__load/* 127.0.0.1:3101
		reverse_proxy 127.0.0.1:3100 {
			import to_app
		}
	}
}
$END
EOF
if ! caddy validate --config "$CADDYFILE" --adapter caddyfile >/tmp/mifplace-load-caddy.log 2>&1; then
  cat /tmp/mifplace-load-caddy.log
  cp -p "$BACKUP" "$CADDYFILE"
  echo "Caddyfile did not validate: put back as it was. The container is running; down.sh removes it."
  exit 1
fi
systemctl reload caddy

echo "== 4/4 Check"
sleep 3
curl -fs -o /dev/null -w 'vu.place/health: %{http_code}\n' https://vu.place/health
echo "Done. The test machine checks https://load.vu.place/health; undo with: sudo bash $DIR/down.sh"
