import { afterEach, describe, expect, it, vi } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { AddressInfo } from 'node:net';
import http, { type Server } from 'node:http';
import { createApp, listen, type AppConfig } from './app.js';
import { serializeCanvas } from './canvas-state.js';
import {
  HEALTH_LIMITS,
  HealthMonitor,
  healthWarnings,
  type HealthSource,
  type ServerHealth,
} from './health.js';

const servers: Server[] = [];
const monitors: HealthMonitor[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  monitors.splice(0).forEach((monitor) => monitor.stop());
  await Promise.all(
    servers.splice(0).map((server) => new Promise<void>((resolve) => server.close(() => resolve())))
  );
});

const MB = 1024 ** 2;
const NOW = 1_760_000_000_000;

// A server that is fine: what HealthMonitor.report() answers, with round numbers
function fine(): ServerHealth {
  return {
    startedAt: NOW - 3_600_000,
    uptimeSeconds: 3600,
    node: 'v24.0.0',
    memory: {
      rss: 300 * MB,
      heapUsed: 100 * MB,
      heapTotal: 120 * MB,
      external: 20 * MB,
      arrayBuffers: 10 * MB,
      limit: 2048 * MB,
    },
    eventLoop: { windowSeconds: 60, p50Ms: 0.5, p99Ms: 4, maxMs: 12 },
    disk: { freeBytes: 20 * 1024 * MB, totalBytes: 80 * 1024 * MB },
    database: { bytes: 50 * MB, walBytes: 4 * MB },
    canvas: {
      lastEventId: 1200,
      lastEventAt: NOW - 1000,
      savedUpTo: 1100,
      savedAt: NOW - 60_000,
      unsavedEvents: 100,
      lastSaveError: null,
    },
    writes: { failures: 0, lastFailure: null },
    start: { canvasLoadMs: 35, canvasReplayedEvents: 12 },
    clerkWebhook: true,
  };
}

function source(health: ServerHealth): HealthSource & { noted: unknown[] } {
  const noted: unknown[] = [];
  return { report: () => health, noteWriteFailure: (error) => noted.push(error), noted };
}

async function serve(config: Partial<AppConfig>) {
  const app = createApp({
    canvasSize: { width: 10, height: 10 },
    palette: [{ id: 0, color: '#000000' }],
    checkDbHealth: () => {},
    getCanvasSnapshot: () => serializeCanvas({ pixels: [], eventId: 0, timestamp: 0 }),
    appendEvent: () => 1,
    ...config,
  });
  const server = await listen(http.createServer(app), 0, '127.0.0.1');
  servers.push(server);
  const { port } = server.address() as AddressInfo;
  return `http://127.0.0.1:${port}`;
}

async function health(config: Partial<AppConfig>) {
  const response = await fetch(`${await serve(config)}/health`);
  return {
    status: response.status,
    cache: response.headers.get('cache-control'),
    body: (await response.json()) as Record<string, unknown>,
  };
}

describe('GET /health', () => {
  it('shows the commit of the build', async () => {
    expect((await health({ commit: 'abc1234' })).body.commit).toBe('abc1234');
  });

  it('shows "dev" without a commit', async () => {
    expect((await health({})).body.commit).toBe('dev');
  });

  it('shows the commit while the database is down', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const down = await health({
      commit: 'abc1234',
      checkDbHealth: () => {
        throw new Error('no database');
      },
      health: source(fine()),
    });
    expect(down.status).toBe(503);
    expect(down.body).toMatchObject({ status: 'down', commit: 'abc1234', DB: { status: 'down' } });
  });

  it('shows the minimal set and nothing more', async () => {
    const answer = await health({ health: source(fine()) });
    expect(answer.status).toBe(200);
    expect(answer.cache).toBe('no-store');
    expect(answer.body).toEqual({
      status: 'ok',
      warnings: [],
      commit: 'dev',
      DB: { status: 'ok', latencyMs: expect.any(String) },
      WS: {},
      uptimeSeconds: 3600,
      memory: { rssMb: 300, limitMb: 2048 },
      eventLoop: { p99Ms: 4 },
      disk: { freeMb: 20 * 1024 },
      canvas: { unsavedEvents: 100, saveFailing: false },
    });
  });

  it('is "degraded" with 200, so Docker keeps the container, and says why', async () => {
    const failing = fine();
    failing.canvas.lastSaveError = { at: NOW, message: 'disk I/O error at /data/mifplace.db' };
    failing.disk = { freeBytes: 100 * MB, totalBytes: 80 * 1024 * MB };
    const answer = await health({ health: source(failing) });
    expect(answer.status).toBe(200);
    expect(answer.body).toMatchObject({
      status: 'degraded',
      warnings: ['disk_low', 'canvas_save_failing'],
      canvas: { saveFailing: true },
    });
    // The messages of the errors are for the administrators only
    expect(JSON.stringify(answer.body)).not.toContain('/data');
  });

  it('ends with a newline, so the shell prompt after `curl -s` starts on its own line', async () => {
    const response = await fetch(`${await serve({ health: source(fine()) })}/health`);
    expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8');
    const text = await response.text();
    expect(text.endsWith('}\n')).toBe(true);
    expect(JSON.parse(text)).toMatchObject({ status: 'ok' });
  });

  it('answers the database and WS only without a monitor (tests of single routes)', async () => {
    expect((await health({})).body).toEqual({
      status: 'ok',
      warnings: [],
      commit: 'dev',
      DB: { status: 'ok', latencyMs: expect.any(String) },
      WS: {},
    });
  });
});

describe('a pixel insert that fails', () => {
  it('is told to the monitor', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const monitor = source(fine());
    const broken = new Error('SQLITE_FULL: database or disk is full');
    const base = await serve({
      health: monitor,
      appendEvent: () => {
        throw broken;
      },
    });
    const response = await fetch(`${base}/api/pixels`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pos: 11, colorIndex: 0 }),
    });
    expect(response.status).toBe(500);
    expect(monitor.noted).toEqual([broken]);
  });
});

describe('healthWarnings', () => {
  it('finds nothing wrong with a server that is fine', () => {
    expect(healthWarnings(fine(), NOW)).toEqual([]);
  });

  it('warns about little free disk', () => {
    const health = fine();
    health.disk = { freeBytes: HEALTH_LIMITS.diskFreeBytes - 1, totalBytes: 80 * 1024 * MB };
    expect(healthWarnings(health, NOW)).toEqual(['disk_low']);
    health.disk = null;
    expect(healthWarnings(health, NOW)).toEqual([]);
  });

  it('warns about memory near the limit of the container, when there is one', () => {
    const health = fine();
    health.memory.rss = 1700 * MB;
    expect(healthWarnings(health, NOW)).toEqual(['memory_high']);
    health.memory.limit = null;
    expect(healthWarnings(health, NOW)).toEqual([]);
  });

  it('warns about a slow event loop', () => {
    const health = fine();
    health.eventLoop.p99Ms = HEALTH_LIMITS.eventLoopP99Ms + 1;
    expect(healthWarnings(health, NOW)).toEqual(['event_loop_slow']);
  });

  it('warns about a failed save of the canvas until a save succeeds', () => {
    const health = fine();
    health.canvas.lastSaveError = { at: NOW - 1000, message: 'disk I/O error' };
    health.canvas.savedAt = NOW - 60_000;
    expect(healthWarnings(health, NOW)).toEqual(['canvas_save_failing']);
    health.canvas.savedAt = null;
    expect(healthWarnings(health, NOW)).toEqual(['canvas_save_failing']);
    health.canvas.savedAt = NOW;
    expect(healthWarnings(health, NOW)).toEqual([]);
  });

  it('warns about a failed insert for a while after it', () => {
    const health = fine();
    health.writes = { failures: 1, lastFailure: { at: NOW - 1000, message: 'SQLITE_FULL' } };
    expect(healthWarnings(health, NOW)).toEqual(['writes_failing']);
    expect(healthWarnings(health, NOW + HEALTH_LIMITS.writeFailureMs)).toEqual([]);
  });
});

describe('HealthMonitor', () => {
  function monitor(dbPath: string, save = { savedUpTo: 0, savedAt: null, lastError: null }) {
    const clock = { now: NOW };
    const created = new HealthMonitor({
      dbPath,
      canvas: () => ({ checkpoint: { eventId: 7, timestamp: NOW - 5 }, save }),
      start: { canvasLoadMs: 3, canvasReplayedEvents: 7 },
      clerkWebhook: false,
      now: () => clock.now,
    });
    monitors.push(created);
    return { monitor: created, clock };
  }

  it('reports the process, the disk, the database files and the canvas', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mifplace-health-'));
    const dbPath = path.join(dir, 'mifplace.db');
    fs.writeFileSync(dbPath, Buffer.alloc(4096));
    fs.writeFileSync(`${dbPath}-wal`, Buffer.alloc(1024));
    try {
      const { monitor: health, clock } = monitor(dbPath);
      clock.now += 90_000;
      const report = health.report();
      expect(report).toMatchObject({
        startedAt: NOW,
        uptimeSeconds: 90,
        node: process.version,
        database: { bytes: 4096, walBytes: 1024 },
        canvas: {
          lastEventId: 7,
          lastEventAt: NOW - 5,
          savedUpTo: 0,
          savedAt: null,
          unsavedEvents: 7,
          lastSaveError: null,
        },
        writes: { failures: 0, lastFailure: null },
        start: { canvasLoadMs: 3, canvasReplayedEvents: 7 },
        clerkWebhook: false,
      });
      expect(report.memory.rss).toBeGreaterThan(0);
      expect(report.disk?.totalBytes).toBeGreaterThan(0);
      expect(report.eventLoop.p99Ms).toBeGreaterThanOrEqual(0);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('answers without a disk or database files it cannot read', () => {
    const report = monitor('/no/such/dir/mifplace.db').monitor.report();
    expect(report.disk).toBeNull();
    expect(report.database).toEqual({ bytes: 0, walBytes: 0 });
  });

  it('counts the failed inserts and keeps the last', () => {
    const { monitor: health, clock } = monitor('/no/such/dir/mifplace.db');
    health.noteWriteFailure(new Error('SQLITE_BUSY'));
    clock.now += 1000;
    health.noteWriteFailure('SQLITE_FULL');
    expect(health.report().writes).toEqual({
      failures: 2,
      lastFailure: { at: NOW + 1000, message: 'SQLITE_FULL' },
    });
  });
});
