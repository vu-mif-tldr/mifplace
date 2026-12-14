#!/usr/bin/env bash
# Undoes up.sh on the production VM (docs/load-test.md, "On the VM"). The owner runs it on the
# server, also after a failed or half-done up.sh; a step with nothing to undo is skipped:
#
#   sudo bash ~/mifplace-load/down.sh
#
#   1. Removes the container mifplace-load and the image mifplace-load:remote (the container's
#      database goes with it).
#   2. Takes the load.vu.place block out of /etc/caddy/Caddyfile (the lines between the markers
#      of up.sh), validates the file and reloads Caddy. If the file is exactly what up.sh left,
#      the copy it made is put back instead.
#   3. Checks that vu.place answers and load.vu.place is no longer served.
# The files in ~/mifplace-load stay; the test machine deletes them over ssh.
set -euo pipefail

CADDYFILE=/etc/caddy/Caddyfile
BACKUP=/etc/caddy/Caddyfile.before-mifplace-load
BEGIN='# >>> mifplace-load (MP-66), removed by down.sh'
END='# <<< mifplace-load'
NAME=mifplace-load
IMAGE=mifplace-load:remote

[[ $EUID -eq 0 ]] || { echo "Run it with sudo"; exit 1; }

echo "== 1/3 Docker"
docker rm -f "$NAME" 2>/dev/null && echo "container removed" || echo "no container"
docker rmi "$IMAGE" 2>/dev/null && echo "image removed" || echo "no image"

echo "== 2/3 Caddy"
if grep -qF "$BEGIN" "$CADDYFILE"; then
  cp -p "$CADDYFILE" /tmp/Caddyfile.with-mifplace-load
  # Everything but the block, and the empty line up.sh put before it
  awk -v begin="$BEGIN" -v end="$END" '
    $0 == begin { if (n && lines[n] == "") n--; skip = 1; next }
    skip { if ($0 == end) skip = 0; next }
    { lines[++n] = $0 }
    END { for (i = 1; i <= n; i++) print lines[i] }
  ' /tmp/Caddyfile.with-mifplace-load > /tmp/Caddyfile.without-mifplace-load
  if [[ -f $BACKUP ]] && cmp -s /tmp/Caddyfile.without-mifplace-load "$BACKUP"; then
    echo "the file is as up.sh left it: putting back $BACKUP"
  else
    echo "the file changed since up.sh: removing only the block"
  fi
  cp /tmp/Caddyfile.without-mifplace-load "$CADDYFILE"
  if ! caddy validate --config "$CADDYFILE" --adapter caddyfile >/tmp/mifplace-load-caddy.log 2>&1; then
    cat /tmp/mifplace-load-caddy.log
    cp -p /tmp/Caddyfile.with-mifplace-load "$CADDYFILE"
    echo "The file without the block does not validate: left as it was, Caddy not reloaded."
    exit 1
  fi
  systemctl reload caddy
  echo "load.vu.place removed, Caddy reloaded"
else
  echo "no load.vu.place block"
fi
rm -f "$BACKUP" /tmp/Caddyfile.with-mifplace-load /tmp/Caddyfile.without-mifplace-load

echo "== 3/3 Check"
sleep 3
curl -fs -o /dev/null -w 'vu.place/health: %{http_code}\n' https://vu.place/health
docker ps --format '{{.Names}}' | grep -qx "$NAME" && echo "WARNING: $NAME still runs" || true
grep -qF 'load.vu.place' "$CADDYFILE" && echo "WARNING: load.vu.place still in $CADDYFILE" || true
echo "Done."
