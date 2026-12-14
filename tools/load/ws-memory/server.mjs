// MP-164: what the WebSocket send buffers cost in memory when clients fall behind. One pixels
// batch every 100 ms to every client, in one of three ways:
//   string  the send loop before MP-164 (the limit check, then the same string to every socket)
//   buffer  the server's ConnectionRegistry (backend/dist): one Buffer for all, no total budget
//   budget  the same with WS_MAX_BUFFERED_TOTAL, 64 MiB by default
// With CATCHUP_BYTES every client also gets a message of its own of that size from 6 s in, 10
// every 10 ms, once the clients have fallen behind: a wave of reconnecting clients and their catch-ups (up to
// WS_MAX_BACKLOG events, some 200 KB each). Prints the process's memory and the bytes queued for
// the clients once a second, and the peaks at the end. Runs in the load image next to clients.cjs; run.sh starts both (docs/load-test.md).
//
//   node server.mjs <string|buffer|budget> [pixels per batch, 640] [seconds, 30]
import { WebSocketServer } from '/app/node_modules/ws/wrapper.mjs';
import { ConnectionRegistry } from '/app/backend/dist/live/registry.js';

const mode = process.argv[2];
if (!['string', 'buffer', 'budget'].includes(mode))
  throw new Error('Mode: string, buffer or budget');
const EVENTS = Number(process.argv[3] ?? 640);
const SECONDS = Number(process.argv[4] ?? 30);
const CLIENTS = Number(process.env.CLIENTS ?? 2000);
// The server's defaults (backend/src/live/config.ts)
const MAX_BUFFERED_BYTES = 256 * 1024;
const MAX_BUFFERED_TOTAL = Number(process.env.WS_MAX_BUFFERED_TOTAL ?? 64 * 1024 * 1024);
const CATCHUP_BYTES = Number(process.env.CATCHUP_BYTES || 0);
const CATCHUP_AT_MS = 6000;
const MiB = (bytes) => Math.round(bytes / 1024 / 1024);

const wss = new WebSocketServer({ port: 3199, perMessageDeflate: false, maxPayload: 1024 });

// Before MP-164: every socket gets the same string
const sockets = new Set();
let slowDropped = 0;
const before = {
  add: (ws) => {
    sockets.add(ws);
    ws.on('close', () => sockets.delete(ws));
    return ws;
  },
  send: (ws, text) => ws.readyState === ws.OPEN && ws.send(text),
  broadcast(text) {
    for (const ws of sockets) {
      if (ws.readyState !== ws.OPEN) continue;
      if (ws.bufferedAmount > MAX_BUFFERED_BYTES) {
        slowDropped++;
        ws.terminate();
        continue;
      }
      ws.send(text);
    }
  },
  stats() {
    let open = 0;
    let buffered = 0;
    for (const ws of sockets) {
      if (ws.readyState !== ws.OPEN) continue;
      open++;
      buffered += ws.bufferedAmount;
    }
    // Every socket's string is turned into bytes of its own: no sharing to count
    return { open, buffered, bufferedMemory: buffered, slowDropped, overBudgetDropped: 0 };
  },
};

let registry;
if (mode !== 'string') {
  const total = mode === 'budget' ? MAX_BUFFERED_TOTAL : Number.MAX_SAFE_INTEGER;
  registry = new ConnectionRegistry({
    maxBufferedBytes: MAX_BUFFERED_BYTES,
    maxBufferedTotal: total,
  });
}
const server = registry
  ? {
      add: (ws) => registry.add(ws, 'bench'),
      send: (connection, text) => registry.send(connection, text),
      broadcast: (text) => registry.broadcast(text),
      stats: () => registry.stats(),
    }
  : before;

let eventId = 1_000_000;
let started = 0;
const clients = [];
const peak = { rss: 0, arrayBuffers: 0, queued: 0, inMemory: 0 };

function batch() {
  const pixels = [];
  for (let i = 0; i < EVENTS; i++) {
    eventId++;
    pixels.push([eventId, (eventId * 7919) % 16384, eventId % 16]);
  }
  server.broadcast(JSON.stringify({ type: 'pixels', pixels, eventId, timestamp: Date.now() }));
}

function sample(tag) {
  const memory = process.memoryUsage();
  const stats = server.stats();
  const now = {
    rss: MiB(memory.rss),
    arrayBuffers: MiB(memory.arrayBuffers),
    queued: MiB(stats.buffered),
    inMemory: MiB(stats.bufferedMemory),
  };
  for (const key of Object.keys(peak)) peak[key] = Math.max(peak[key], now[key]);
  const t = ((Date.now() - started) / 1000).toFixed(1);
  console.log(
    `${tag} t=${t} s, open ${stats.open}, dropped slow ${stats.slowDropped} / over budget ${stats.overBudgetDropped}, RSS ${now.rss} MiB, Buffers ${now.arrayBuffers} MiB, queued ${now.queued} MiB, of it in memory ${now.inMemory} MiB`
  );
  return stats;
}

wss.on('connection', (ws) => {
  clients.push(server.add(ws));
  if (started || clients.length < CLIENTS) return;
  started = Date.now();
  console.log(`${mode}: ${CLIENTS} clients connected, ${EVENTS} pixels a batch`);
  const batches = setInterval(batch, 100);
  const samples = setInterval(() => sample('sample'), 1000);
  if (CATCHUP_BYTES) {
    setTimeout(() => {
      // A string of its own for each, as live-server.ts sends a catch-up on connect: 10 clients
      // every 10 ms, a wave of 2000 reconnects in 2 s
      let next = 0;
      const wave = setInterval(() => {
        for (const client of clients.slice(next, next + 10)) {
          server.send(client, `${eventId}`.padEnd(CATCHUP_BYTES, ' '));
        }
        next += 10;
        if (next < clients.length) return;
        clearInterval(wave);
        console.log(`catch-ups of ${CATCHUP_BYTES} bytes sent`);
      }, 10);
    }, CATCHUP_AT_MS);
  }
  setTimeout(() => {
    clearInterval(batches);
    clearInterval(samples);
    const stats = sample('end');
    console.log(
      `peak ${mode}: RSS ${peak.rss} MiB, Buffers ${peak.arrayBuffers} MiB, queued ${peak.queued} MiB (summed over the clients), of it in memory ${peak.inMemory} MiB; dropped slow ${stats.slowDropped}, over budget ${stats.overBudgetDropped}`
    );
    process.exit(0);
  }, SECONDS * 1000);
});
