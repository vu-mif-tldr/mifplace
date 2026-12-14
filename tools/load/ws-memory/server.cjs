// MP-164: what the WebSocket send buffers cost in memory when clients fall behind. The send loop
// of backend/src/live/registry.ts (the limit check, then send) for every client, one pixels batch
// every 100 ms, sent as a string (before MP-164) or as one Buffer for all (after). Prints the
// process's memory and the bytes queued for the clients once a second, and the peaks at the end.
// Runs in the load image next to clients.cjs; run.sh starts both (docs/load-test.md).
//
//   node server.cjs <string|buffer> [pixels per batch, 640] [seconds, 30]
const { WebSocketServer } = require('/app/node_modules/ws');

const mode = process.argv[2];
if (mode !== 'string' && mode !== 'buffer') throw new Error('Mode: string or buffer');
const EVENTS = Number(process.argv[3] ?? 640);
const SECONDS = Number(process.argv[4] ?? 30);
const CLIENTS = Number(process.env.CLIENTS ?? 2000);
// WS_MAX_BUFFERED_BYTES
const LIMIT = 256 * 1024;
const TEXT = { binary: false };
const MiB = (bytes) => Math.round(bytes / 1024 / 1024);

const wss = new WebSocketServer({ port: 3199, perMessageDeflate: false, maxPayload: 1024 });
let dropped = 0;
let eventId = 1_000_000;
let started = 0;
const peak = { rss: 0, arrayBuffers: 0, queued: 0 };

function batch() {
  const pixels = [];
  for (let i = 0; i < EVENTS; i++) {
    eventId++;
    pixels.push([eventId, (eventId * 7919) % 16384, eventId % 16]);
  }
  const text = JSON.stringify({ type: 'pixels', pixels, eventId, timestamp: Date.now() });
  const data = mode === 'buffer' ? Buffer.from(text) : text;
  for (const ws of wss.clients) {
    if (ws.readyState !== ws.OPEN) continue;
    if (ws.bufferedAmount > LIMIT) {
      dropped++;
      ws.terminate();
      continue;
    }
    ws.send(data, TEXT);
  }
}

function sample(tag) {
  const memory = process.memoryUsage();
  let open = 0;
  let queued = 0;
  for (const ws of wss.clients) {
    if (ws.readyState !== ws.OPEN) continue;
    open++;
    queued += ws.bufferedAmount;
  }
  const now = { rss: MiB(memory.rss), arrayBuffers: MiB(memory.arrayBuffers), queued: MiB(queued) };
  for (const key of Object.keys(peak)) peak[key] = Math.max(peak[key], now[key]);
  const t = ((Date.now() - started) / 1000).toFixed(1);
  console.log(
    `${tag} t=${t} s, open ${open}, dropped ${dropped}, RSS ${now.rss} MiB, Buffers ${now.arrayBuffers} MiB, queued ${now.queued} MiB`
  );
}

wss.on('connection', () => {
  if (started || wss.clients.size < CLIENTS) return;
  started = Date.now();
  console.log(`${mode}: ${CLIENTS} clients connected, ${EVENTS} pixels a batch`);
  const batches = setInterval(batch, 100);
  const samples = setInterval(() => sample('sample'), 1000);
  setTimeout(() => {
    clearInterval(batches);
    clearInterval(samples);
    sample('end');
    console.log(
      `peak ${mode}: RSS ${peak.rss} MiB, Buffers ${peak.arrayBuffers} MiB, queued ${peak.queued} MiB (summed over the clients)`
    );
    process.exit(0);
  }, SECONDS * 1000);
});
