// MP-164: the clients for server.mjs. They read normally for a few seconds, then only in a short
// burst every few seconds, so their queues on the server grow and are written out in pieces: a
// page on a bad network, or k6 falling behind. Runs in the load image; run.sh starts it.
//
//   node clients.cjs [seconds of normal reading, 5] [ms between bursts, 3000]
const { WebSocket } = require('/app/node_modules/ws');

const CLIENTS = Number(process.env.CLIENTS ?? 2000);
const READ_S = Number(process.argv[2] ?? 5);
const BURST_EVERY_MS = Number(process.argv[3] ?? 3000);
const BURST_MS = 5;

// A paused socket does not keep the process alive
setInterval(() => {}, 1000);

const sockets = [];
for (let i = 0; i < CLIENTS; i++) {
  const ws = new WebSocket(`ws://${process.env.SERVER ?? 'ws-memory-server'}:3199`);
  ws.on('error', () => {});
  sockets.push(ws);
}

const each = (action) => {
  for (const ws of sockets) if (ws._socket) ws._socket[action]();
};

setTimeout(() => {
  console.log(`reading only ${BURST_MS} ms every ${BURST_EVERY_MS} ms from now`);
  each('pause');
  setInterval(() => {
    each('resume');
    setTimeout(() => each('pause'), BURST_MS);
  }, BURST_EVERY_MS);
}, READ_S * 1000);
