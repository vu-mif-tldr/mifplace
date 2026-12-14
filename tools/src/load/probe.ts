// What the load server measures about itself, once a second: how late the event loop runs,
// how much of one CPU core the process uses, its memory and the size of the database files.
// k6 sees the answers from outside; this is the inside, for finding which one gives out first.
import * as fs from 'node:fs';
import { monitorEventLoopDelay } from 'node:perf_hooks';

export interface Sample {
  // Unix ms at the end of the interval
  t: number;
  // Event loop delay in the interval, ms: median, 99th percentile and the worst
  lagP50: number;
  lagP99: number;
  lagMax: number;
  // CPU time of the process in the interval, in % of one core (above 100 with worker threads)
  cpu: number;
  // Resident memory and the V8 heap in use, bytes
  rss: number;
  heapUsed: number;
  // Memory of C++ objects tied to JS ones, Buffers included, and of the Buffers alone, bytes
  external: number;
  arrayBuffers: number;
  // The bytes queued for the WebSocket clients and not yet written to their sockets, summed
  // over the clients, and the memory they take, a batch the clients share counted once
  // (registry.ts), when the probe is given the live server's stats
  wsBuffered: number;
  wsMemory: number;
  // The database file with its WAL, bytes
  dbBytes: number;
}

export function fileBytes(file: string): number {
  try {
    return fs.statSync(file).size;
  } catch {
    return 0;
  }
}

// The database with its write-ahead log, which holds what is not checkpointed yet
export function dbBytes(dbPath: string): number {
  return fileBytes(dbPath) + fileBytes(`${dbPath}-wal`);
}

// How often the event loop delay is sampled
const RESOLUTION_MS = 10;

// Calls emit with a sample every intervalMs until the returned function is called. The timer
// does not keep the process alive, so the server stops as usual.
export function startProbe(
  dbPath: string,
  emit: (sample: Sample) => void,
  intervalMs = 1000,
  ws: () => { buffered: number; bufferedMemory: number } = () => ({
    buffered: 0,
    bufferedMemory: 0,
  })
): () => void {
  const delay = monitorEventLoopDelay({ resolution: RESOLUTION_MS });
  delay.enable();
  let cpu = process.cpuUsage();
  let at = performance.now();

  const timer = setInterval(() => {
    const now = performance.now();
    const used = process.cpuUsage(cpu);
    const memory = process.memoryUsage();
    const queues = ws();
    // The histogram holds the whole interval of its timer: an idle loop shows RESOLUTION_MS
    const ms = (ns: number) => Math.max(0, Math.round(ns / 1e4 - RESOLUTION_MS * 100) / 100);
    emit({
      t: Date.now(),
      lagP50: ms(delay.percentile(50)),
      lagP99: ms(delay.percentile(99)),
      lagMax: ms(delay.max),
      cpu: Math.round(((used.user + used.system) / 1000 / (now - at)) * 1000) / 10,
      rss: memory.rss,
      heapUsed: memory.heapUsed,
      external: memory.external,
      arrayBuffers: memory.arrayBuffers,
      wsBuffered: queues.buffered,
      wsMemory: queues.bufferedMemory,
      dbBytes: dbBytes(dbPath),
    });
    delay.reset();
    cpu = process.cpuUsage();
    at = now;
  }, intervalMs);
  timer.unref();

  return () => {
    clearInterval(timer);
    delay.disable();
  };
}
