import type { Response } from 'express';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import type { LiveStats } from './live/live-server.js';
import type { Checkpoint } from './live/protocol.js';

// What the server knows about itself (docs/api.md, "Health"): GET /health, public, for Docker,
// the load test and a monitor outside, and GET /api/admin/health with the details for the
// administrators. /health has no rate limit, so everything here is cheap: counters kept in
// memory, process.memoryUsage() and a few stat calls, never a query beyond SELECT 1 and never a
// call to another service (a Clerk outage must not make our container unhealthy).

// Above these the status is "degraded": still 200, so Docker keeps the container healthy, but
// a monitor outside sees it, with the reason in `warnings`
export const HEALTH_LIMITS = {
  // Free space on the disk of the database. Full, SQLite refuses every pixel while SELECT 1
  // still answers.
  diskFreeBytes: 1024 ** 3,
  // Resident memory as a share of the container's limit (mem_limit in compose.prod.yaml): at
  // the limit the container is killed and restarted
  memoryShare: 0.8,
  // Event loop delay, 99th percentile of the last full window. The load tests stayed far below.
  eventLoopP99Ms: 200,
  // A pixel insert that failed this recently
  writeFailureMs: 5 * 60_000,
};

// How long one window of the event loop delay is
export const EVENT_LOOP_WINDOW_MS = 60_000;

export type HealthWarning =
  'disk_low' | 'memory_high' | 'event_loop_slow' | 'canvas_save_failing' | 'writes_failing';

export interface Failure {
  // Unix ms
  at: number;
  message: string;
}

// What the canvas saver reports (CanvasSaver.status)
export interface CanvasSaveStatus {
  // The last event of the saved canvas; 0 when none is saved
  savedUpTo: number;
  // When it was written (Unix ms); null when none is saved
  savedAt: number | null;
  // The last save that failed, also when a later one succeeded
  lastError: Failure | null;
}

export interface EventLoopDelay {
  // The window these are from, in seconds; shorter until the first full window after the start
  windowSeconds: number;
  p50Ms: number;
  p99Ms: number;
  maxMs: number;
}

// Everything the monitor knows: the answer of GET /api/admin/health besides the database check
export interface ServerHealth {
  // Unix ms
  startedAt: number;
  uptimeSeconds: number;
  node: string;
  // Bytes. limit is the container's memory limit; null outside a container without one.
  memory: {
    rss: number;
    heapUsed: number;
    heapTotal: number;
    external: number;
    arrayBuffers: number;
    limit: number | null;
  };
  eventLoop: EventLoopDelay;
  // The disk of the database, bytes; null when it cannot be read
  disk: { freeBytes: number; totalBytes: number } | null;
  // The database file and its write-ahead log, bytes
  database: { bytes: number; walBytes: number };
  canvas: {
    lastEventId: number;
    // Unix ms; null before the first pixel
    lastEventAt: number | null;
    savedUpTo: number;
    savedAt: number | null;
    // Events in memory that the saved canvas does not have yet, by event id: the next start
    // replays them from the log
    unsavedEvents: number;
    lastSaveError: Failure | null;
  };
  // Pixel inserts that failed for any reason other than the rules of the game (cooldown, lock,
  // a reused request id): counted since the start
  writes: { failures: number; lastFailure: Failure | null };
  // How the canvas was built in memory at the start
  start: { canvasLoadMs: number; canvasReplayedEvents: number };
  // Whether POST /api/webhooks/clerk is on (CLERK_WEBHOOK_SIGNING_SECRET)
  clerkWebhook: boolean;
}

// What the app needs from the monitor (AppConfig.health)
export interface HealthSource {
  report(): ServerHealth;
  // A pixel insert failed unexpectedly (the 500 of POST /api/pixels)
  noteWriteFailure(error: unknown): void;
}

export interface HealthMonitorOptions {
  dbPath: string;
  // The checkpoint of the canvas in memory and what the saver did
  canvas: () => { checkpoint: Checkpoint; save: CanvasSaveStatus };
  start: { canvasLoadMs: number; canvasReplayedEvents: number };
  clerkWebhook: boolean;
  now?: () => number;
  windowMs?: number;
}

// How often the event loop delay is sampled
const RESOLUTION_MS = 10;

// The histogram holds the whole interval of its timer, so an idle loop shows RESOLUTION_MS:
// it is subtracted, as in the load test's probe (tools/src/load/probe.ts)
const lagMs = (ns: number) => Math.max(0, Math.round(ns / 1e4 - RESOLUTION_MS * 100) / 100);

function fileBytes(file: string): number {
  try {
    return fs.statSync(file).size;
  } catch {
    return 0;
  }
}

// The container's memory limit (cgroup), null when there is none: Node answers 0 then, or a
// number above the machine's memory
function memoryLimit(): number | null {
  const limit = process.constrainedMemory();
  return limit > 0 && limit < os.totalmem() ? limit : null;
}

export class HealthMonitor implements HealthSource {
  private readonly startedAt: number;
  private readonly now: () => number;
  private readonly delay: ReturnType<typeof monitorEventLoopDelay>;
  private readonly timer: NodeJS.Timeout;
  private windowStart: number;
  private lastWindow: EventLoopDelay | null = null;
  private failures = 0;
  private lastFailure: Failure | null = null;

  constructor(private readonly options: HealthMonitorOptions) {
    this.now = options.now ?? Date.now;
    this.startedAt = this.now();
    this.windowStart = performance.now();
    this.delay = monitorEventLoopDelay({ resolution: RESOLUTION_MS });
    this.delay.enable();
    // Keeps the last full window and starts the next. It does not keep the process alive.
    this.timer = setInterval(() => {
      this.lastWindow = this.readDelay();
      this.delay.reset();
      this.windowStart = performance.now();
    }, options.windowMs ?? EVENT_LOOP_WINDOW_MS);
    this.timer.unref();
  }

  private readDelay(): EventLoopDelay {
    // An empty histogram (no sample yet) answers NaN or a huge minimum: nothing to report
    const empty = this.delay.count === 0;
    return {
      windowSeconds: Math.round((performance.now() - this.windowStart) / 1000),
      p50Ms: empty ? 0 : lagMs(this.delay.percentile(50)),
      p99Ms: empty ? 0 : lagMs(this.delay.percentile(99)),
      maxMs: empty ? 0 : lagMs(this.delay.max),
    };
  }

  noteWriteFailure(error: unknown): void {
    this.failures += 1;
    this.lastFailure = {
      at: this.now(),
      message: error instanceof Error ? error.message : String(error),
    };
  }

  report(): ServerHealth {
    const now = this.now();
    const memory = process.memoryUsage();
    const { checkpoint, save } = this.options.canvas();
    let disk: ServerHealth['disk'] = null;
    try {
      const stats = fs.statfsSync(path.dirname(this.options.dbPath));
      disk = { freeBytes: stats.bavail * stats.bsize, totalBytes: stats.blocks * stats.bsize };
    } catch {
      // Left null: the warning needs a number, and /health must answer anyway
    }
    return {
      startedAt: this.startedAt,
      uptimeSeconds: Math.floor((now - this.startedAt) / 1000),
      node: process.version,
      memory: {
        rss: memory.rss,
        heapUsed: memory.heapUsed,
        heapTotal: memory.heapTotal,
        external: memory.external,
        arrayBuffers: memory.arrayBuffers,
        limit: memoryLimit(),
      },
      eventLoop: this.lastWindow ?? this.readDelay(),
      disk,
      database: {
        bytes: fileBytes(this.options.dbPath),
        walBytes: fileBytes(`${this.options.dbPath}-wal`),
      },
      canvas: {
        lastEventId: checkpoint.eventId,
        lastEventAt: checkpoint.eventId === 0 ? null : checkpoint.timestamp,
        savedUpTo: save.savedUpTo,
        savedAt: save.savedAt,
        unsavedEvents: Math.max(0, checkpoint.eventId - save.savedUpTo),
        lastSaveError: save.lastError,
      },
      writes: { failures: this.failures, lastFailure: this.lastFailure },
      start: this.options.start,
      clerkWebhook: this.options.clerkWebhook,
    };
  }

  stop(): void {
    clearInterval(this.timer);
    this.delay.disable();
  }
}

// What is wrong, in a fixed order; empty when nothing is
export function healthWarnings(health: ServerHealth, now: number): HealthWarning[] {
  const warnings: HealthWarning[] = [];
  if (health.disk && health.disk.freeBytes < HEALTH_LIMITS.diskFreeBytes) warnings.push('disk_low');
  const { rss, limit } = health.memory;
  if (limit !== null && rss > limit * HEALTH_LIMITS.memoryShare) warnings.push('memory_high');
  if (health.eventLoop.p99Ms > HEALTH_LIMITS.eventLoopP99Ms) warnings.push('event_loop_slow');
  // Failing until a save succeeds after the failure
  const { lastSaveError, savedAt } = health.canvas;
  if (lastSaveError && (savedAt === null || lastSaveError.at > savedAt)) {
    warnings.push('canvas_save_failing');
  }
  const { lastFailure } = health.writes;
  if (lastFailure && now - lastFailure.at < HEALTH_LIMITS.writeFailureMs) {
    warnings.push('writes_failing');
  }
  return warnings;
}

type DbHealth = { status: 'ok'; latencyMs: string } | { status: 'down' };

// The answer of GET /health
export interface PublicHealth {
  status: 'ok' | 'degraded' | 'down';
  warnings: HealthWarning[];
  commit: string;
  DB: DbHealth;
  WS: LiveStats | Record<string, never>;
  // The rest is there when the server has a monitor (always, but not in tests of single routes)
  uptimeSeconds?: number;
  // Megabytes (MiB), rounded
  memory?: { rssMb: number; limitMb: number | null };
  eventLoop?: { p99Ms: number };
  disk?: { freeMb: number } | null;
  canvas?: { unsavedEvents: number; saveFailing: boolean };
}

// The answer of GET /api/admin/health: the public status and everything the monitor knows
export type AdminHealth = { success: true } & Pick<
  PublicHealth,
  'status' | 'warnings' | 'commit' | 'DB' | 'WS'
> &
  Partial<ServerHealth>;

export interface HealthInputs {
  commit: string;
  checkDb: () => void;
  liveStats?: () => LiveStats;
  server?: HealthSource;
  now: () => number;
}

const mb = (bytes: number) => Math.round(bytes / 1024 ** 2);

// Reads everything once, for one answer
export function readHealth({ commit, checkDb, liveStats, server, now }: HealthInputs) {
  let db: DbHealth;
  try {
    const start = performance.now();
    checkDb();
    db = { status: 'ok', latencyMs: (performance.now() - start).toFixed(2) };
  } catch (error) {
    console.error('Database health check failed:', error);
    db = { status: 'down' };
  }
  const details = server?.report();
  const warnings = details ? healthWarnings(details, now()) : [];
  const status: PublicHealth['status'] =
    db.status === 'down' ? 'down' : warnings.length > 0 ? 'degraded' : 'ok';
  return { status, warnings, commit, DB: db, WS: liveStats?.() ?? {}, details };
}

type Health = ReturnType<typeof readHealth>;

// Only the numbers a monitor outside needs: the error messages, the sizes of the database and
// the settings stay for the administrators
export function publicHealth({ details, ...health }: Health): PublicHealth {
  if (!details) return health;
  return {
    ...health,
    uptimeSeconds: details.uptimeSeconds,
    memory: {
      rssMb: mb(details.memory.rss),
      limitMb: details.memory.limit === null ? null : mb(details.memory.limit),
    },
    eventLoop: { p99Ms: details.eventLoop.p99Ms },
    disk: details.disk && { freeMb: mb(details.disk.freeBytes) },
    canvas: {
      unsavedEvents: details.canvas.unsavedEvents,
      saveFailing: health.warnings.includes('canvas_save_failing'),
    },
  };
}

// JSON with a newline at the end, so `curl -s .../health` leaves the shell prompt on a line of
// its own. Not cached: every answer is read fresh.
export function sendHealth(res: Response, status: number, body: PublicHealth | AdminHealth) {
  res
    .status(status)
    .set('Cache-Control', 'no-store')
    .type('application/json')
    .send(`${JSON.stringify(body)}\n`);
}

export function adminHealth({ details, ...health }: Health): AdminHealth {
  return { success: true, ...health, ...details };
}
