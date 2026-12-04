import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterEach, describe, it } from 'vitest';
import Database from 'better-sqlite3';
import { MIGRATIONS_DIR, MifDb, loadMigrations, migrate } from '@mifplace/db';
import { createApp } from './app.js';
import { ConsoleMailer } from './mailer.js';
import { PasswordHasher } from './auth/password.js';
import { PixelCooldown, cooldownState, pixelCooldownFromEnv } from './cooldown.js';
import { pixelPlacer } from './canvas-log.js';
import { CanvasStore, type CanvasEvent } from './canvas-state.js';

// The cooldown between two pixels (FR-8, FR-14, FR-16): the settings, then the whole app with
// a real database, where the check runs in the transaction of the insert.

const ADMIN = 'admin@mif.vu.lt';
const USER = 'jonas@mif.stud.vu.lt';
const PASSWORD = 'correct horse battery';
const MINUTE = 60 * 1000;
const START = 1_000_000_000_000;

describe('pixelCooldownFromEnv', () => {
  it('is a minute by default and reads whole seconds, 0 turns it off', () => {
    assert.equal(pixelCooldownFromEnv({}), MINUTE);
    assert.equal(pixelCooldownFromEnv({ PIXEL_COOLDOWN_SECONDS: '' }), MINUTE);
    assert.equal(pixelCooldownFromEnv({ PIXEL_COOLDOWN_SECONDS: '300' }), 300_000);
    assert.equal(pixelCooldownFromEnv({ PIXEL_COOLDOWN_SECONDS: '0' }), 0);
    assert.equal(pixelCooldownFromEnv({ PIXEL_COOLDOWN_SECONDS: '86400' }), 86_400_000);
  });

  it.each(['-1', '1.5', '1e3', ' 60', '60s', '86401'])('stops at start on %j', (value) => {
    assert.throws(
      () => pixelCooldownFromEnv({ PIXEL_COOLDOWN_SECONDS: value }),
      new RegExp(`Invalid PIXEL_COOLDOWN_SECONDS: ${value.replace('.', '\\.')}`)
    );
  });
});

describe('cooldownState', () => {
  it('reports a cooldown that is over, or never started, as nothing left', () => {
    assert.deepEqual(cooldownState(MINUTE, undefined, 5000), {
      cooldownMs: MINUTE,
      nextPlacementAt: null,
      retryAfterMs: 0,
    });
    assert.deepEqual(cooldownState(MINUTE, 5000, 5000), {
      cooldownMs: MINUTE,
      nextPlacementAt: null,
      retryAfterMs: 0,
    });
    assert.deepEqual(cooldownState(MINUTE, 65_000, 5000), {
      cooldownMs: MINUTE,
      nextPlacementAt: 65_000,
      retryAfterMs: MINUTE,
    });
  });
});

describe('PixelCooldown', () => {
  function store(stored: number | null = null, last?: number) {
    return {
      stored,
      getPixelCooldownMs: () => stored,
      setPixelCooldownMs: () => {},
      getLastPlacementAt: () => last,
    };
  }

  it('uses the setting until an administrator has set a length', () => {
    assert.equal(new PixelCooldown(store(), MINUTE).lengthMs(), MINUTE);
    assert.equal(new PixelCooldown(store(), MINUTE).setByAdmin(), false);
    assert.equal(new PixelCooldown(store(5000), MINUTE).lengthMs(), 5000);
    assert.equal(new PixelCooldown(store(0), MINUTE).lengthMs(), 0);
    assert.equal(new PixelCooldown(store(0), MINUTE).setByAdmin(), true);
  });

  it('gives an administrator none', () => {
    const cooldown = new PixelCooldown(store(null, 1000), MINUTE);
    assert.equal(cooldown.forUser({ role: 'user' }), MINUTE);
    assert.equal(cooldown.forUser({ role: 'admin' }), 0);
    assert.deepEqual(cooldown.stateOf({ id: 1, role: 'admin' }, 2000), {
      cooldownMs: 0,
      nextPlacementAt: null,
      retryAfterMs: 0,
    });
    assert.deepEqual(cooldown.stateOf({ id: 1, role: 'user' }, 2000), {
      cooldownMs: MINUTE,
      nextPlacementAt: 1000 + MINUTE,
      retryAfterMs: MINUTE - 1000,
    });
  });
});

type Json = {
  success?: boolean;
  code?: string;
  error?: string;
  eventId?: number;
  cooldownMs?: number;
  nextPlacementAt?: number | null;
  retryAfterMs?: number;
  defaultCooldownMs?: number;
  setByAdmin?: boolean;
};

let server: Server | undefined;
let mif: MifDb | undefined;

afterEach(() => {
  server?.close();
  server = undefined;
  mif?.close();
  mif = undefined;
});

async function start({ pixelCooldownMs = MINUTE }: { pixelCooldownMs?: number } = {}) {
  const raw = new Database(':memory:');
  raw.pragma('foreign_keys = ON');
  migrate(raw, loadMigrations(MIGRATIONS_DIR));
  const db = (mif = new MifDb(raw));
  const mailer = new ConsoleMailer(() => {});
  // `step` moves the clock on at every read, so an answer that read it twice would be off
  const clock = { now: START, step: 0 };
  const read = () => {
    const now = clock.now;
    clock.now += clock.step;
    return now;
  };
  // The time each pixel request passed to appendEvent
  const placedAt: number[] = [];
  // What would go to the open pages
  const published: CanvasEvent[] = [];
  const canvas = new CanvasStore({ width: 4, height: 4 });
  const placer = pixelPlacer(db, canvas, (event) => published.push(event));
  const app = createApp({
    canvasSize: { width: 4, height: 4 },
    palette: [{ id: 0, color: '#000000' }],
    checkDbHealth: () => {},
    getCanvasState: () => ({ pixels: [], eventId: 0, timestamp: 0 }),
    // The real check and the real placing, as server.ts wires them; the time comes from the
    // app, read on the clock of the test (auth.now)
    appendEvent: (event, cooldownMs, now) => {
      placedAt.push(now);
      return placer(event, cooldownMs, now);
    },
    rateLimits: { pixelsPerMinute: 1000 },
    pixelCooldownMs,
    auth: {
      store: db,
      mailer,
      publicUrl: 'http://localhost:3000',
      emailDomains: ['vu.lt'],
      adminEmails: [ADMIN],
      hasher: new PasswordHasher({ memoryKiB: 8, passes: 1, parallelism: 1 }),
      now: read,
    },
  });
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server!.once('listening', resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  async function call(
    method: 'GET' | 'POST',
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
      retryAfter: res.headers.get('retry-after'),
      body: (await res.json()) as Json,
      cookie: res.headers.getSetCookie()[0]?.split(';')[0],
    };
  }

  const signIn = async (email: string) => {
    const login = await call('POST', '/api/auth/login', { body: { email, password: PASSWORD } });
    assert.ok(login.cookie, `sign-in of ${email}`);
    return login.cookie;
  };

  // Registers, verifies and signs in; returns the session cookie
  async function signUp(email: string): Promise<string> {
    const body = { email, password: PASSWORD };
    assert.equal((await call('POST', '/api/auth/register', { body })).status, 202);
    const token = mailer.sent[mailer.sent.length - 1]!.text.match(/#\/verify\/([\w-]{43})/)![1];
    assert.equal((await call('POST', '/api/auth/verify', { body: { token } })).status, 200);
    return signIn(email);
  }

  const place = (cookie: string, pos = 0) =>
    call('POST', '/api/pixels', { cookie, body: { pos, colorIndex: 0 } });

  return { call, signIn, signUp, place, clock, db, canvas, published, placedAt };
}

describe('POST /api/pixels with a cooldown', () => {
  it('accepts one pixel per cooldown and says how long to wait', async () => {
    const { place, signUp, clock } = await start();
    const jonas = await signUp(USER);

    const first = await place(jonas);
    assert.equal(first.status, 201);
    assert.deepEqual(first.body, {
      success: true,
      eventId: 1,
      cooldownMs: MINUTE,
      nextPlacementAt: START + MINUTE,
      retryAfterMs: MINUTE,
    });

    clock.now = START + 10_500;
    const early = await place(jonas, 1);
    assert.equal(early.status, 429);
    assert.equal(early.retryAfter, '50');
    assert.deepEqual(early.body, {
      success: false,
      code: 'cooldown',
      error: 'Wait 50 s before placing another pixel.',
      cooldownMs: MINUTE,
      nextPlacementAt: START + MINUTE,
      retryAfterMs: MINUTE - 10_500,
    });

    clock.now = START + MINUTE;
    assert.equal((await place(jonas, 1)).status, 201);
  });

  it('answers from the instant the database checked and stored', async () => {
    const { place, signUp, clock, published, placedAt } = await start();
    const jonas = await signUp(USER);
    clock.step = 7;

    const first = await place(jonas);
    assert.equal(first.status, 201);
    const at = placedAt[placedAt.length - 1]!;
    assert.equal(published[0]!.timestamp, at);
    assert.equal(first.body.nextPlacementAt, at + MINUTE);
    assert.equal(first.body.retryAfterMs, MINUTE);

    const early = await place(jonas, 1);
    assert.equal(early.status, 429);
    const triedAt = placedAt[placedAt.length - 1]!;
    assert.ok(triedAt > at);
    assert.equal(early.body.nextPlacementAt, at + MINUTE);
    assert.equal(early.body.retryAfterMs, at + MINUTE - triedAt);
    assert.equal(early.retryAfter, String(Math.ceil((at + MINUTE - triedAt) / 1000)));
  });

  it('cannot be passed by parallel requests from several tabs', async () => {
    const { place, signUp, signIn, db } = await start();
    const tabs = [await signUp(USER), await signIn(USER), await signIn(USER)];

    const answers = await Promise.all(
      Array.from({ length: 12 }, (_, i) => place(tabs[i % tabs.length]!, i))
    );
    assert.deepEqual(answers.map((answer) => answer.status).sort(), [
      201,
      ...Array<number>(11).fill(429),
    ]);
    assert.equal(db.getLastEventId(), 1);
    assert.ok(answers.filter((a) => a.status === 429).every((a) => a.body.code === 'cooldown'));
  });

  it('is per person: another account places at once', async () => {
    const { place, signUp } = await start();
    const jonas = await signUp(USER);
    const ona = await signUp('ona@mif.stud.vu.lt');
    assert.equal((await place(jonas)).status, 201);
    assert.equal((await place(ona)).status, 201);
    assert.equal((await place(jonas)).status, 429);
  });

  it('lets an administrator place without a cooldown', async () => {
    const { place, signUp, call } = await start();
    const admin = await signUp(ADMIN);
    for (let pos = 0; pos < 5; pos += 1) {
      const placed = await place(admin, pos);
      assert.equal(placed.status, 201);
      assert.equal(placed.body.cooldownMs, 0);
      assert.equal(placed.body.nextPlacementAt, null);
    }
    assert.deepEqual((await call('GET', '/api/cooldown', { cookie: admin })).body, {
      success: true,
      cooldownMs: 0,
      nextPlacementAt: null,
      retryAfterMs: 0,
    });
  });

  it('is off with PIXEL_COOLDOWN_SECONDS=0', async () => {
    const { place, signUp } = await start({ pixelCooldownMs: 0 });
    const jonas = await signUp(USER);
    assert.equal((await place(jonas, 0)).status, 201);
    assert.equal((await place(jonas, 1)).status, 201);
  });
});

describe('GET /api/cooldown', () => {
  it('tells a page that has just opened where its user stands', async () => {
    const { call, place, signUp, signIn, clock } = await start();
    const jonas = await signUp(USER);
    assert.deepEqual((await call('GET', '/api/cooldown', { cookie: jonas })).body, {
      success: true,
      cooldownMs: MINUTE,
      nextPlacementAt: null,
      retryAfterMs: 0,
    });

    await place(jonas);
    clock.now = START + 20_000;
    // Another browser of the same account sees the same cooldown
    const other = await signIn(USER);
    assert.deepEqual((await call('GET', '/api/cooldown', { cookie: other })).body, {
      success: true,
      cooldownMs: MINUTE,
      nextPlacementAt: START + MINUTE,
      retryAfterMs: MINUTE - 20_000,
    });

    clock.now = START + MINUTE;
    assert.equal((await call('GET', '/api/cooldown', { cookie: jonas })).body.retryAfterMs, 0);
  });

  it('needs a session', async () => {
    const { call } = await start();
    const answer = await call('GET', '/api/cooldown');
    assert.equal(answer.status, 401);
    assert.equal(answer.body.code, 'unauthenticated');
  });
});

describe('/api/admin/cooldown', () => {
  it('changes the cooldown while the server runs and logs it', async () => {
    const { call, place, signUp, clock, db } = await start();
    const admin = await signUp(ADMIN);
    const jonas = await signUp(USER);

    assert.deepEqual((await call('GET', '/api/admin/cooldown', { cookie: admin })).body, {
      success: true,
      cooldownMs: MINUTE,
      defaultCooldownMs: MINUTE,
      setByAdmin: false,
    });

    assert.equal((await place(jonas)).status, 201);
    const set = await call('POST', '/api/admin/cooldown', {
      cookie: admin,
      body: { cooldownMs: 5000 },
    });
    assert.deepEqual(set.body, {
      success: true,
      cooldownMs: 5000,
      defaultCooldownMs: MINUTE,
      setByAdmin: true,
    });
    // The very next pixel is measured with the new length
    clock.now = START + 4000;
    const early = await place(jonas, 1);
    assert.equal(early.status, 429);
    assert.equal(early.body.retryAfterMs, 1000);
    assert.equal(early.body.cooldownMs, 5000);
    clock.now = START + 5000;
    assert.equal((await place(jonas, 1)).status, 201);
    assert.equal((await call('GET', '/api/cooldown', { cookie: jonas })).body.cooldownMs, 5000);

    // 0 turns it off, null goes back to PIXEL_COOLDOWN_SECONDS
    await call('POST', '/api/admin/cooldown', { cookie: admin, body: { cooldownMs: 0 } });
    assert.equal((await place(jonas, 2)).status, 201);
    const reset = await call('POST', '/api/admin/cooldown', {
      cookie: admin,
      body: { cooldownMs: null },
    });
    assert.equal(reset.body.cooldownMs, MINUTE);
    assert.equal(reset.body.setByAdmin, false);
    assert.equal((await place(jonas, 3)).status, 429);

    const adminId = db.findUserByEmail(ADMIN)!.id;
    assert.deepEqual(
      db.getAdminLog(10).map((row) => [row.admin_id, row.action, row.target_user_id, row.details]),
      [
        [adminId, 'set_cooldown', null, null],
        [adminId, 'set_cooldown', null, '0'],
        [adminId, 'set_cooldown', null, '5000'],
      ]
    );
  });

  it('is for administrators only and checks the value', async () => {
    const { call, signUp, db } = await start();
    const admin = await signUp(ADMIN);
    const jonas = await signUp(USER);

    const refused = await call('POST', '/api/admin/cooldown', {
      cookie: jonas,
      body: { cooldownMs: 0 },
    });
    assert.equal(refused.status, 403);
    assert.equal(refused.body.code, 'forbidden');
    assert.equal((await call('GET', '/api/admin/cooldown', { cookie: jonas })).status, 403);

    for (const body of [{}, { cooldownMs: -1 }, { cooldownMs: 1.5 }, { cooldownMs: '60000' }]) {
      const bad = await call('POST', '/api/admin/cooldown', { cookie: admin, body });
      assert.equal(bad.status, 400, JSON.stringify(body));
      assert.equal(bad.body.code, 'invalid_request');
    }
    assert.equal(db.getPixelCooldownMs(), null);
    assert.equal(db.getAdminLog(10).length, 0);
  });
});

describe('POST /api/pixels repeated with the same requestId (MP-71)', () => {
  const REQUEST = '6f9619ff-8b86-d011-b42d-00c04fc964ff';

  it('answers a retry with the first pixel, even within the cooldown, and sends it once', async () => {
    const { call, signUp, clock, db, canvas, published } = await start();
    const jonas = await signUp(USER);
    const body = { pos: 5, colorIndex: 0, requestId: REQUEST };

    const first = await call('POST', '/api/pixels', { cookie: jonas, body });
    assert.equal(first.status, 201);
    assert.equal(first.body.eventId, 1);

    // The answer was lost; the client sends the same request 3 s later
    clock.now = START + 3000;
    const retry = await call('POST', '/api/pixels', { cookie: jonas, body });
    assert.equal(retry.status, 201);
    assert.deepEqual(retry.body, {
      success: true,
      eventId: 1,
      // Where the user stands now, measured from the first pixel
      cooldownMs: MINUTE,
      nextPlacementAt: START + MINUTE,
      retryAfterMs: MINUTE - 3000,
    });
    assert.equal(db.getLastEventId(), 1);
    assert.deepEqual(
      published.map((event) => event.eventId),
      [1]
    );
    assert.equal(canvas.snapshot().eventId, 1);

    // A new pixel with a new id still waits for the cooldown
    const next = await call('POST', '/api/pixels', {
      cookie: jonas,
      body: { ...body, requestId: crypto.randomUUID() },
    });
    assert.equal(next.status, 429);
    assert.equal(next.body.code, 'cooldown');
  });

  it('still recognises the retry once the cooldown is over', async () => {
    const { call, signUp, clock, db } = await start();
    const jonas = await signUp(USER);
    const body = { pos: 1, colorIndex: 0, requestId: REQUEST };
    await call('POST', '/api/pixels', { cookie: jonas, body });

    clock.now = START + 2 * MINUTE;
    const late = await call('POST', '/api/pixels', { cookie: jonas, body });
    assert.equal(late.status, 201);
    assert.equal(late.body.eventId, 1);
    assert.equal(late.body.nextPlacementAt, null);
    assert.equal(db.getLastEventId(), 1);
  });

  it('refuses the id for another pixel and keeps ids apart per account', async () => {
    const { call, signUp, db, published } = await start({ pixelCooldownMs: 0 });
    const jonas = await signUp(USER);
    const ona = await signUp('ona@mif.stud.vu.lt');
    const body = { pos: 1, colorIndex: 0, requestId: REQUEST };
    assert.equal((await call('POST', '/api/pixels', { cookie: jonas, body })).status, 201);

    const moved = await call('POST', '/api/pixels', { cookie: jonas, body: { ...body, pos: 2 } });
    assert.equal(moved.status, 422);
    assert.equal(moved.body.code, 'request_id_reused');
    assert.equal(db.getLastEventId(), 1);

    // The same id from someone else is their own pixel
    const other = await call('POST', '/api/pixels', { cookie: ona, body });
    assert.equal(other.status, 201);
    assert.equal(other.body.eventId, 2);
    assert.equal(published.length, 2);
  });

  it('places every request without an id, as before', async () => {
    const { call, signUp } = await start({ pixelCooldownMs: 0 });
    const jonas = await signUp(USER);
    const body = { pos: 1, colorIndex: 0 };
    assert.equal((await call('POST', '/api/pixels', { cookie: jonas, body })).body.eventId, 1);
    assert.equal((await call('POST', '/api/pixels', { cookie: jonas, body })).body.eventId, 2);
  });

  it.each(['short', 'x'.repeat(65), 'not a valid id at all', 42, null])(
    'rejects the requestId %j with 400',
    async (requestId) => {
      const { call, signUp, db } = await start();
      const jonas = await signUp(USER);
      const bad = await call('POST', '/api/pixels', {
        cookie: jonas,
        body: { pos: 1, colorIndex: 0, requestId },
      });
      assert.equal(bad.status, 400);
      assert.match(bad.body.error!, /^requestId: /);
      assert.equal(db.getLastEventId(), 0);
    }
  );
});
