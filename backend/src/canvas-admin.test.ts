import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterEach, describe, it, vi } from 'vitest';
import Database from 'better-sqlite3';
import { MIGRATIONS_DIR, MifDb, loadMigrations, migrate } from '@mifplace/db';
import { PixelsMessageSchema, toPosition } from '@mifplace/shared';
import { createApp } from './app.js';
import { ConsoleMailer } from './mailer.js';
import { PasswordHasher } from './auth/password.js';
import { areaRestorer, loadCanvas, pixelPlacer } from './canvas-log.js';
import { CanvasStore } from './canvas-state.js';
import { Broadcaster } from './live/broadcaster.js';
import type { RestoreArea } from './auth/admin.js';

// Locked areas (FR-17) and restoring an area (FR-15), MP-153: the whole app with a real
// database, memory and the live batches wired as server.ts wires them.

const ADMIN = 'admin@mif.vu.lt';
const USER = 'jonas@mif.stud.vu.lt';
const PASSWORD = 'correct horse battery';
const START = 1_000_000_000_000;
const SIZE = { width: 8, height: 8 };
const BATCH_MS = 20;

type Json = Record<string, unknown> & { success?: boolean; code?: string; error?: string };

let server: Server | undefined;
let mif: MifDb | undefined;
let live: Broadcaster | undefined;

afterEach(() => {
  server?.close();
  server = undefined;
  live?.close();
  live = undefined;
  mif?.close();
  mif = undefined;
});

// restoreArea replaces the real restorer, for a failure nobody expects
async function start({ restoreArea }: { restoreArea?: RestoreArea } = {}) {
  const raw = new Database(':memory:');
  raw.pragma('foreign_keys = ON');
  migrate(raw, loadMigrations(MIGRATIONS_DIR));
  raw.prepare('UPDATE canvas SET width = ?, height = ?').run(SIZE.width, SIZE.height);
  const db = (mif = new MifDb(raw));
  const mailer = new ConsoleMailer(() => {});
  const clock = { now: START };
  // What the open pages would get: one string per batch
  const sent: string[] = [];
  live = new Broadcaster({ batchMs: BATCH_MS }, (data) => sent.push(data), {
    eventId: 0,
    timestamp: 0,
  });
  const canvas = new CanvasStore(SIZE);
  const publish = (event: Parameters<Broadcaster['publish']>[0]) => live!.publish(event);
  const app = createApp({
    canvasSize: SIZE,
    palette: [0, 1, 2, 3, 4, 5, 6, 7].map((id) => ({ id, color: `#00000${id}` })),
    checkDbHealth: () => {},
    getCanvasState: () => canvas.snapshot(),
    appendEvent: pixelPlacer(db, canvas, publish),
    restoreArea: restoreArea ?? areaRestorer(db, canvas, publish),
    rateLimits: { pixelsPerMinute: 1000 },
    pixelCooldownMs: 0,
    auth: {
      store: db,
      mailer,
      publicUrl: 'http://localhost:3000',
      emailDomains: ['vu.lt'],
      adminEmails: [ADMIN],
      hasher: new PasswordHasher({ memoryKiB: 8, passes: 1, parallelism: 1 }),
      now: () => clock.now,
    },
  });
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server!.once('listening', resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  async function call(
    method: 'GET' | 'POST' | 'DELETE',
    path: string,
    { cookie, body }: { cookie?: string; body?: unknown } = {}
  ) {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: {
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(cookie ? { Cookie: cookie } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return {
      status: res.status,
      body: (await res.json()) as Json,
      cookie: res.headers.getSetCookie()[0]?.split(';')[0],
    };
  }

  async function signUp(email: string): Promise<string> {
    const body = { email, password: PASSWORD };
    assert.equal((await call('POST', '/api/auth/register', { body })).status, 202);
    const token = mailer.sent[mailer.sent.length - 1]!.text.match(/#\/verify\/([\w-]{43})/)![1];
    assert.equal((await call('POST', '/api/auth/verify', { body: { token } })).status, 200);
    const login = await call('POST', '/api/auth/login', { body });
    assert.ok(login.cookie);
    return login.cookie;
  }

  const place = (cookie: string, x: number, y: number, colorIndex: number) =>
    call('POST', '/api/pixels', {
      cookie,
      body: { pos: toPosition(SIZE, x, y), colorIndex },
    });
  // The colour of every cell of the snapshot, row by row
  const picture = async (cookie: string) => {
    const { body } = await call('GET', '/api/canvas', { cookie });
    const pixels = body.pixels as number[];
    return Array.from({ length: SIZE.height }, (_, y) =>
      pixels.slice(y * SIZE.width, (y + 1) * SIZE.width)
    );
  };
  const batches = async () => {
    await new Promise((resolve) => setTimeout(resolve, BATCH_MS * 3));
    return sent.splice(0).map((data) => PixelsMessageSchema.parse(JSON.parse(data)));
  };

  return { call, signUp, place, picture, batches, clock, db, canvas, raw };
}

describe('locked areas (FR-17)', () => {
  it('refuses a user inside a locked area with 423, lets an administrator in', async () => {
    const { call, signUp, place, db } = await start();
    const admin = await signUp(ADMIN);
    const jonas = await signUp(USER);

    const locked = await call('POST', '/api/admin/locks', {
      cookie: admin,
      body: { area: { x0: 2, y0: 2, x1: 4, y1: 3 } },
    });
    assert.equal(locked.status, 201);
    const lock = locked.body.lock as { id: number };
    assert.deepEqual(locked.body, {
      success: true,
      lock: {
        id: lock.id,
        area: { x0: 2, y0: 2, x1: 4, y1: 3 },
        createdBy: db.findUserByEmail(ADMIN)!.id,
        createdAt: START,
      },
    });

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const refused = await place(jonas, 4, 3, 1);
    assert.equal(refused.status, 423);
    // One line in the server log, with the lock and the user, never the email
    const jonasId = db.findUserByEmail(USER)!.id;
    assert.deepEqual(
      warn.mock.calls.map((call) => call[call.length - 1] as unknown),
      [`Refused 423 POST /api/pixels: locked area ${lock.id}, user ${jonasId}`]
    );
    warn.mockRestore();
    assert.deepEqual(refused.body, {
      success: false,
      code: 'locked',
      error: 'An administrator locked this area: pixels cannot be placed here for now.',
      area: { x0: 2, y0: 2, x1: 4, y1: 3 },
    });
    assert.equal(db.getLastEventId(), 0);
    // Next to it, and the administrator inside it
    assert.equal((await place(jonas, 5, 3, 1)).status, 201);
    assert.equal((await place(admin, 3, 3, 1)).status, 201);

    // Unlocked: the user places there again
    const lifted = await call('DELETE', `/api/admin/locks/${lock.id}`, { cookie: admin });
    assert.equal(lifted.status, 200);
    assert.deepEqual((await call('GET', '/api/admin/locks', { cookie: admin })).body, {
      success: true,
      locks: [],
    });
    assert.equal((await place(jonas, 4, 3, 1)).status, 201);
    assert.equal(
      (await call('DELETE', `/api/admin/locks/${lock.id}`, { cookie: admin })).status,
      404
    );
    assert.equal((await call('DELETE', '/api/admin/locks/abc', { cookie: admin })).status, 404);
    assert.deepEqual(
      db.getAdminLog(10).map((row) => row.action),
      ['unlock', 'lock']
    );
  });

  it('refuses every one of many parallel pixels after the lock', async () => {
    const { call, signUp, place, db } = await start();
    const admin = await signUp(ADMIN);
    const jonas = await signUp(USER);
    await call('POST', '/api/admin/locks', {
      cookie: admin,
      body: { area: { x0: 0, y0: 0, x1: 7, y1: 0 } },
    });
    const answers = await Promise.all(
      Array.from({ length: 16 }, (_, i) => place(jonas, i % 8, 0, 1))
    );
    assert.deepEqual(
      answers.map((a) => a.status),
      Array(16).fill(423)
    );
    assert.equal(db.getLastEventId(), 0);
  });

  it('checks the area against the canvas and the corners against each other', async () => {
    const { call, signUp } = await start();
    const admin = await signUp(ADMIN);
    const lock = (area: unknown) =>
      call('POST', '/api/admin/locks', { cookie: admin, body: { area } });
    const off = await lock({ x0: 0, y0: 0, x1: 8, y1: 0 });
    assert.deepEqual(
      [off.status, off.body.code, off.body.error],
      [400, 'invalid_request', 'area: must be on the canvas (8 x 8).']
    );
    const turned = await lock({ x0: 3, y0: 0, x1: 2, y1: 0 });
    assert.deepEqual([turned.status, turned.body.code], [400, 'invalid_request']);
    assert.match(turned.body.error!, /x0 must not be greater than x1/);
    assert.equal((await lock({ x0: -1, y0: 0, x1: 2, y1: 0 })).status, 400);
    assert.equal((await lock({ x0: 0.5, y0: 0, x1: 2, y1: 0 })).status, 400);
    assert.equal((await lock(undefined)).status, 400);
    const stray = await lock({ x0: 0, y0: 0, x1: 1, y1: 1, z: 3 });
    assert.deepEqual([stray.status, stray.body.code], [400, 'invalid_request']);
    assert.match(stray.body.error!, /"z"/);
  });
});

describe('POST /api/admin/restore (FR-15)', () => {
  it('puts the area back: snapshot, live batch and the log on a restart agree', async () => {
    const { call, signUp, place, picture, batches, clock, db, canvas, raw } = await start();
    const admin = await signUp(ADMIN);
    const jonas = await signUp(USER);
    // Cells of the area (1,1)..(3,2) as [x, y, colour], and a cell outside it
    const art = [
      [1, 1, 2],
      [1, 2, 2],
      [2, 2, 3],
      [3, 2, 1],
    ];
    for (const [x, y, color] of art) assert.equal((await place(jonas, x!, y!, color!)).status, 201);
    await place(jonas, 6, 6, 4);
    const beforeVandal = db.getLastEventId();
    const momentAt = clock.now;
    // The vandalism, in and around the area
    clock.now += 60_000;
    for (const [x, y] of [
      [1, 1],
      [2, 1],
      [3, 2],
      [6, 6],
    ]) {
      await place(jonas, x!, y!, 7);
    }
    await batches();

    clock.now += 60_000;
    const dry = await call('POST', '/api/admin/restore', {
      cookie: admin,
      body: { area: { x0: 1, y0: 1, x1: 3, y1: 2 }, at: momentAt, dryRun: true },
    });
    // The vandal's three pixels inside the area; the one at (6,6) is outside
    assert.deepEqual(dry.body.changedBy, [
      {
        userId: db.findUserByEmail(USER)!.id,
        pixels: 3,
        firstEventId: beforeVandal + 1,
        firstAt: momentAt + 60_000,
        lastAt: momentAt + 60_000,
      },
    ]);
    const restored = await call('POST', '/api/admin/restore', {
      cookie: admin,
      body: { area: { x0: 1, y0: 1, x1: 3, y1: 2 }, at: momentAt },
    });
    assert.equal(restored.status, 200);
    // After the four pixels of the vandal
    const first = beforeVandal + 5;
    assert.deepEqual(restored.body, {
      success: true,
      dryRun: false,
      toEventId: beforeVandal,
      toEventAt: momentAt,
      // Who painted since: in a dry run only
      changedBy: null,
      changes: 2,
      // (1,1) and (3,2) changed; (1,2) and (2,2) did not; (2,1) had no colour then and has the
      // vandal's now, so without blankColorId it keeps it; (3,1) has none then and now
      written: 2,
      firstEventId: first,
      lastEventId: first + 1,
      blankCells: 1,
    });

    const expected = [
      [-1, -1, -1, -1, -1, -1, -1, -1],
      [-1, 2, 7, -1, -1, -1, -1, -1],
      [-1, 2, 3, 1, -1, -1, -1, -1],
    ];
    const snapshot = await picture(admin);
    assert.deepEqual(snapshot.slice(0, 3), expected);
    assert.equal(snapshot[6]![6], 7, 'outside the area the vandal stays');

    // One live message with both cells, the ids of the log
    const sent = await batches();
    assert.equal(sent.length, 1);
    assert.deepEqual(sent[0]!.pixels, [
      [first, toPosition(SIZE, 1, 1), 2],
      [first + 1, toPosition(SIZE, 3, 2), 1],
    ]);
    // The log replayed from the start, as at a restart, is the same canvas as memory
    assert.deepEqual(loadCanvas(new MifDb(raw), SIZE).snapshot(), canvas.snapshot());
    assert.equal(db.getAdminLog(1)[0]!.action, 'restore');
  });

  it('paints a cell painted on the empty canvas with blankColorId, not one still empty', async () => {
    const { call, signUp, place, picture } = await start();
    const admin = await signUp(ADMIN);
    const jonas = await signUp(USER);
    await place(jonas, 0, 0, 5);
    const restore = await call('POST', '/api/admin/restore', {
      cookie: admin,
      body: { area: { x0: 0, y0: 0, x1: 1, y1: 0 }, eventId: 0, blankColorId: 1 },
    });
    assert.equal(restore.status, 200);
    assert.deepEqual([restore.body.written, restore.body.blankCells], [1, 1]);
    assert.deepEqual((await picture(admin))[0]!.slice(0, 3), [1, -1, -1]);
  });

  it('refuses a bad request before writing anything', async () => {
    const { call, signUp, place, db } = await start();
    const admin = await signUp(ADMIN);
    await place(admin, 0, 0, 1);
    const restore = (body: unknown) => call('POST', '/api/admin/restore', { cookie: admin, body });
    const area = { x0: 0, y0: 0, x1: 1, y1: 1 };
    const cases: [unknown, RegExp][] = [
      [{ area }, /give exactly one of eventId and at/],
      [{ area, eventId: 1, at: 5 }, /give exactly one of eventId and at/],
      [{ area, eventId: 2 }, /there is no event 2, the last one is 1/],
      [{ area, eventId: 0, blankColorId: 99 }, /color not in palette/],
      [{ area: { x0: 0, y0: 0, x1: 0, y1: 8 }, eventId: 0 }, /on the canvas/],
      [{ area: { x0: 0, y0: 0, x1: 63, y1: 64 }, eventId: 0 }, /at most 4096 cells/],
      // Seconds for milliseconds, and a time to come
      [
        { area, at: Math.floor(START / 1000) },
        /before the first pixel \(\d+\).*eventId 0 is the empty canvas/,
      ],
      [
        { area, at: START + 60_000 },
        new RegExp(`is after the server's time \\(${START}\\); times are Unix milliseconds`),
      ],
      [{ area, eventId: 0, dryRun: 'yes' }, /dryRun/],
      // A misspelt flag is refused, not ignored: the restore would run for real
      [{ area, eventId: 0, dry_run: true }, /dry_run/],
      [{ area, eventId: 0, dryrun: true }, /dryrun/],
      // Also inside the area, where a misplaced flag would otherwise be dropped
      [{ area: { ...area, dryRun: true }, eventId: 0 }, /dryRun/],
    ];
    for (const [body, message] of cases) {
      const answer = await restore(body);
      assert.equal(answer.status, 400, JSON.stringify(body));
      assert.equal(answer.body.code, 'invalid_request');
      assert.match(answer.body.error!, message);
    }
    assert.equal(db.getLastEventId(), 1);
    assert.equal(db.getAdminLog(10).length, 0);
  });
});

describe('a dry run of a restore', () => {
  it('answers what would change, sends nothing and logs nothing', async () => {
    const { call, signUp, place, batches, db } = await start();
    const admin = await signUp(ADMIN);
    await place(admin, 0, 0, 5);
    await place(admin, 1, 0, 5);
    await batches();
    const dry = await call('POST', '/api/admin/restore', {
      cookie: admin,
      body: { area: { x0: 0, y0: 0, x1: 2, y1: 0 }, eventId: 0, blankColorId: 1, dryRun: true },
    });
    assert.deepEqual(dry.body, {
      success: true,
      dryRun: true,
      toEventId: 0,
      toEventAt: null,
      changedBy: [
        {
          userId: db.findUserByEmail(ADMIN)!.id,
          pixels: 2,
          firstEventId: 1,
          firstAt: START,
          lastAt: START,
        },
      ],
      // (2,0) has no colour then and now: nothing to do there
      changes: 2,
      written: 0,
      firstEventId: null,
      lastEventId: null,
      blankCells: 2,
    });
    assert.equal(db.getLastEventId(), 2);
    assert.equal(db.getAdminLog(10).length, 0);
    assert.deepEqual(await batches(), []);
  });
});

describe('locking the same area twice', () => {
  it('answers the lock in force with 200, so one unlock opens the area', async () => {
    const { call, signUp, place } = await start();
    const admin = await signUp(ADMIN);
    const jonas = await signUp(USER);
    const body = { area: { x0: 0, y0: 0, x1: 1, y1: 1 } };
    const first = await call('POST', '/api/admin/locks', { cookie: admin, body });
    const again = await call('POST', '/api/admin/locks', { cookie: admin, body });
    assert.deepEqual([first.status, again.status], [201, 200]);
    assert.deepEqual(again.body.lock, first.body.lock);
    const id = (first.body.lock as { id: number }).id;
    const lifted = await call('DELETE', `/api/admin/locks/${id}`, { cookie: admin });
    assert.deepEqual(
      [lifted.status, lifted.body.success, lifted.body.lock],
      [200, true, first.body.lock]
    );
    assert.equal((await place(jonas, 0, 0, 1)).status, 201);
    // Lifted already, never there, or not an id at all
    for (const path of [`${id}`, '99', 'abc']) {
      const gone = await call('DELETE', `/api/admin/locks/${path}`, { cookie: admin });
      assert.deepEqual(
        [gone.status, gone.body.code, gone.body.error],
        [404, 'not_found', 'There is no such lock in force.'],
        path
      );
    }
  });
});

describe('a restore that fails for a reason nobody expected', () => {
  it('answers 500, not a 400 that blames the request', async () => {
    const { call, signUp } = await start({
      restoreArea: () => {
        throw new Error('disk full');
      },
    });
    const admin = await signUp(ADMIN);
    const answer = await call('POST', '/api/admin/restore', {
      cookie: admin,
      body: { area: { x0: 0, y0: 0, x1: 0, y1: 0 }, eventId: 0 },
    });
    assert.deepEqual([answer.status, answer.body.success], [500, false]);
  });
});

describe('the canvas routes of /api/admin', () => {
  it('are for administrators only', async () => {
    const { call, signUp } = await start();
    const jonas = await signUp(USER);
    const routes: ['GET' | 'POST' | 'DELETE', string, unknown][] = [
      ['GET', '/api/admin/locks', undefined],
      ['POST', '/api/admin/locks', { area: { x0: 0, y0: 0, x1: 0, y1: 0 } }],
      ['DELETE', '/api/admin/locks/1', undefined],
      ['POST', '/api/admin/restore', { area: { x0: 0, y0: 0, x1: 0, y1: 0 }, eventId: 0 }],
    ];
    for (const [method, path, body] of routes) {
      const user = await call(method, path, { cookie: jonas, body });
      assert.deepEqual([user.status, user.body.code], [403, 'forbidden'], `${method} ${path}`);
      const nobody = await call(method, path, { body });
      assert.deepEqual([nobody.status, nobody.body.code], [401, 'unauthenticated']);
    }
  });
});
