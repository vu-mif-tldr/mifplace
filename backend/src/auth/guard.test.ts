import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterEach, describe, it } from 'vitest';
import Database from 'better-sqlite3';
import { MIGRATIONS_DIR, MifDb, loadMigrations, migrate, type NewEvent } from '@mifplace/db';
import { createApp } from '../app.js';
import type { RateLimits } from '../rate-limits.js';
import { ConsoleMailer } from '../mailer.js';
import type { AuthOptions, SessionsEnded } from './clerk.js';
import { createFakeClerk } from './clerk.test.js';

// The whole app with Clerk accounts: what answers without a session, what needs one, and who
// a placed pixel belongs to.

const EMAIL = 'jonas@mif.stud.vu.lt';

let server: Server | undefined;
let mif: MifDb | undefined;

afterEach(() => {
  server?.close();
  server = undefined;
  mif?.close();
  mif = undefined;
});

type Json = { success?: boolean; code?: string; error?: string; eventId?: number };

async function start(options: Partial<AuthOptions> = {}, rateLimits: Partial<RateLimits> = {}) {
  const raw = new Database(':memory:');
  raw.pragma('foreign_keys = ON');
  migrate(raw, loadMigrations(MIGRATIONS_DIR));
  mif = new MifDb(raw);
  const mailer = new ConsoleMailer(() => {});
  const clerk = createFakeClerk();
  const clock = { now: 1_000_000_000_000 };
  const placed: NewEvent[] = [];
  const ended: SessionsEnded[] = [];
  const app = createApp({
    canvasSize: { width: 4, height: 4 },
    palette: [{ id: 0, color: '#000000' }],
    checkDbHealth: () => {},
    getCanvasState: () => ({ pixels: [], eventId: 0, timestamp: 0 }),
    appendEvent: (event) => placed.push(event),
    rateLimits,
    waitlist: { store: mif, mailer, publicUrl: 'http://localhost:3000' },
    auth: {
      store: mif,
      emailDomains: ['vu.lt'],
      clerk,
      now: () => clock.now,
      onSessionsEnded: (which) => ended.push(which),
      ...options,
    },
  });
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server!.once('listening', resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  async function call(
    method: 'GET' | 'POST',
    path: string,
    { token, body, origin }: { token?: string; body?: unknown; origin?: string } = {}
  ) {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: {
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(origin ? { Origin: origin } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json = res.headers.get('content-type')?.includes('json');
    return {
      status: res.status,
      body: (json ? await res.json() : {}) as Json,
    };
  }

  return { call, clerk, placed, ended, raw, db: mif, clock, base };
}

const pixel = { pos: 3, colorIndex: 0 };

describe('routes without a session', () => {
  it('refuses the canvas, the palette, the size and a pixel with 401', async () => {
    const { call, placed } = await start();
    for (const path of ['/api/palette', '/api/canvas/size', '/api/canvas']) {
      const res = await call('GET', path);
      assert.equal(res.status, 401, path);
      assert.deepEqual(res.body, {
        success: false,
        code: 'unauthenticated',
        error: 'Not signed in.',
      });
    }
    const post = await call('POST', '/api/pixels', { body: pixel });
    assert.equal(post.status, 401);
    assert.equal(placed.length, 0);
    // A route that does not exist tells nothing either
    assert.equal((await call('GET', '/api/anything')).status, 401);
    // A made-up token is not a session
    assert.equal((await call('GET', '/api/canvas', { token: 'invalid-token' })).status, 401);
  });

  it('still answers the health check, /api/auth/config, /api/auth/me and the waitlist', async () => {
    const { call } = await start({ publishableKey: 'pk_test_example' });
    assert.equal((await call('GET', '/health')).status, 200);
    assert.equal((await call('POST', '/api/waitlist', { body: { email: 'a@vu.lt' } })).status, 202);
    const config = await call('GET', '/api/auth/config');
    assert.equal(config.status, 200);
    assert.deepEqual(config.body, { success: true, publishableKey: 'pk_test_example' });
    // Its own 401: asking who is signed in is allowed to everyone
    assert.equal((await call('GET', '/api/auth/me')).body.code, 'unauthenticated');
  });

  it('counts them under the shared limit of the routes that need a session', async () => {
    const { call } = await start({}, { sessionPerMinute: 3 });
    for (const path of ['/api/palette', '/api/canvas', '/api/anything']) {
      assert.equal((await call('GET', path)).status, 401, path);
    }
    assert.equal((await call('GET', '/api/canvas/size')).status, 429);
    assert.equal((await call('POST', '/api/pixels', { body: pixel })).status, 429);
    // The public routes have limits of their own
    assert.equal((await call('GET', '/api/auth/me')).status, 401);
    assert.equal((await call('GET', '/health')).status, 200);
  });
});

describe('routes with a Clerk session', () => {
  it('answers the canvas routes and stores a pixel with the user who placed it', async () => {
    const { call, clerk, placed, db } = await start();
    const token = clerk.signIn(EMAIL);
    for (const path of ['/api/palette', '/api/canvas/size', '/api/canvas']) {
      assert.equal((await call('GET', path, { token })).status, 200, path);
    }
    const res = await call('POST', '/api/pixels', { token, body: pixel });
    assert.equal(res.status, 201);
    const userId = db.findUserByEmail(EMAIL)!.id;
    assert.notEqual(userId, 0);
    assert.deepEqual(placed, [{ user_id: userId, color_id: 0, position: 3 }]);

    // Another user, another id
    const other = clerk.signIn('ona@vu.lt');
    await call('POST', '/api/pixels', { token: other, body: pixel });
    assert.equal(placed[1]!.user_id, db.findUserByEmail('ona@vu.lt')!.id);
  });

  it('refuses a pixel sent from another site even with a session', async () => {
    const { call, clerk, placed, base } = await start({
      allowedOrigins: ['http://localhost:5173'],
    });
    const token = clerk.signIn(EMAIL);
    const foreign = await call('POST', '/api/pixels', {
      token,
      body: pixel,
      origin: 'https://evil.example',
    });
    assert.equal(foreign.status, 403);
    assert.equal(foreign.body.code, 'forbidden_origin');
    assert.equal(placed.length, 0);
    // Our own page and a configured origin may; reading is never refused for its origin
    assert.equal(
      (await call('POST', '/api/pixels', { token, body: pixel, origin: base })).status,
      201
    );
    assert.equal(
      (await call('POST', '/api/pixels', { token, body: pixel, origin: 'http://localhost:5173' }))
        .status,
      201
    );
    assert.equal(
      (await call('GET', '/api/canvas', { token, origin: 'https://evil.example' })).status,
      200
    );
  });

  it('stops at once for a blocked user or a revoked Clerk session', async () => {
    const { call, clerk, raw } = await start();
    const blocked = clerk.signIn(EMAIL);
    assert.equal((await call('GET', '/api/canvas', { token: blocked })).status, 200);
    raw.prepare('UPDATE users SET banned_at = 1 WHERE email = ?').run(EMAIL);
    const denied = await call('GET', '/api/canvas', { token: blocked });
    assert.equal(denied.status, 403);
    assert.equal(denied.body.code, 'banned');
    assert.equal((await call('POST', '/api/pixels', { token: blocked, body: pixel })).status, 403);

    const token = clerk.signIn('ona@vu.lt');
    assert.equal((await call('GET', '/api/canvas', { token })).status, 200);
    clerk.signOut(token);
    assert.equal((await call('GET', '/api/canvas', { token })).status, 401);
  });
});
