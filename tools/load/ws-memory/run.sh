#!/usr/bin/env bash
# MP-164, from the repository root: the memory of the WebSocket send buffers with clients that
# fall behind, sending a string to every client (before MP-164), one Buffer (after) and one
# Buffer with the budget of all the queues together (WS_MAX_BUFFERED_TOTAL); see server.mjs. The
# server gets the production VM's limits (1 CPU, 1 GB); the clients run in a second container on
# the same Docker network, so that TCP pushes back on the server (a port published to macOS is
# drained by Docker's proxy and never fills). Small TCP buffers on both sides make the queues
# reach Node within seconds instead of after the kernel's megabytes. docs/load-test.md.
#
#   bash tools/load/ws-memory/run.sh [ms between the clients' reads, 3000] [modes, all three]
#   CATCHUP_BYTES=200000 bash tools/load/ws-memory/run.sh 3000 'buffer budget'   (catch-ups too)
set -euo pipefail

BURST_EVERY_MS="${1:-3000}"
MODES="${2:-string buffer budget}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
DIR="$ROOT/tools/load/ws-memory"
IMAGE=mifplace-load-ws-memory
NET=mifplace-ws-memory

docker build -q -t "$IMAGE" -f "$ROOT/tools/load/Dockerfile" "$ROOT" > /dev/null
docker network create "$NET" > /dev/null 2>&1 || true

cleanup() { docker rm -f ws-memory-server ws-memory-clients > /dev/null 2>&1 || true; }
trap cleanup EXIT

for mode in $MODES; do
  cleanup
  docker run -d --name ws-memory-server --network "$NET" --cpus=1 --memory=1g \
    --sysctl 'net.ipv4.tcp_wmem=4096 16384 65536' \
    -e "CATCHUP_BYTES=${CATCHUP_BYTES:-}" \
    -v "$DIR:/bench:ro" "$IMAGE" node /bench/server.mjs "$mode" > /dev/null
  sleep 2
  docker run -d --name ws-memory-clients --network "$NET" \
    --sysctl 'net.ipv4.tcp_rmem=4096 16384 65536' \
    -v "$DIR:/bench:ro" "$IMAGE" node /bench/clients.cjs 5 "$BURST_EVERY_MS" > /dev/null
  docker wait ws-memory-server > /dev/null
  docker logs ws-memory-server 2>&1 | tail -n 1
  echo "  out of memory: $(docker inspect ws-memory-server --format '{{.State.OOMKilled}}')"
done
