import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterEach, describe, it, vi } from 'vitest';
import Database from 'better-sqlite3';
import { MIGRATIONS_DIR, MifDb, loadMigrations, migrate } from '@mifplace/db';
import { createApp, type AppConfig } from '../app.js';
import { adminEmailsFromEnv } from './config.js';
import type { AuthOptions, SessionsEnded } from './clerk.js';
import { createFakeClerk } from './clerk.test.js';
import { serializeCanvas } from '../canvas-state.js';
import type { ServerHealth } from '../health.js';

// The admin routes on the whole app with a real SQLite database and Clerk auth.

const ADMIN = 'admin@mif.vu.lt';
const USER = 'jonas@mif.stud.vu.lt';

let server: Server | undefined;
let mif: MifDb | undefined;

afterEach(() => {
  vi.restoreAllMocks();
  server?.close();
  server = undefined;
  mif?.close();
  mif = undefined;
});

type Account = {
  id: number;
  email: string;
  role: string;
  bannedAt: number | null;
  banReason: string | null;
  deletedAt: number | null;
  sessions: number | null;
};
type Json = {
  success?: boolean;
  code?: string;
  error?: string;
  user?: Account;
  users?: Account[];
  ended?: number;
};

async function start(options: Partial<AuthOptions> = {}, config: Partial<AppConfig> = {}) {
  const raw = new Database(':memory:');
  raw.pragma('foreign_keys = ON');
  migrate(raw, loadMigrations(MIGRATIONS_DIR));
  const db = (mif = new MifDb(raw));
  const clerk = createFakeClerk();
  const clock = { now: 1_000_000_000_000 };
  const ended: SessionsEnded[] = [];
  const app = createApp({
    canvasSize: { width: 4, height: 4 },
    palette: [{ id: 0, color: '#000000' }],
    checkDbHealth: () => {},
    getCanvasSnapshot: () => serializeCanvas({ pixels: [], eventId: 0, timestamp: 0 }),
    appendEvent: () => 1,
    auth: {
      store: db,
      emailDomains: ['vu.lt'],
      adminEmails: [ADMIN],
      clerk,
      now: () => clock.now,
      onSessionsEnded: (which) => ended.push(which),
      ...options,
    },
    ...config,
  });
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server!.once('listening', resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  async function call(
    method: 'GET' | 'POST' | 'DELETE',
    path: string,
    { token, body }: { token?: string; body?: unknown } = {}
  ) {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: {
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json = res.headers.get('content-type')?.includes('json');
    return {
      status: res.status,
      body: (json ? await res.json() : {}) as Json,
    };
  }

  // Creates a Clerk session and provisions the local user row via GET /api/auth/me
  async function signUp(email: string): Promise<string> {
    const token = clerk.signIn(email);
    assert.equal((await call('GET', '/api/auth/me', { token })).status, 200);
    return token;
  }

  const idOf = (email: string) => db.findUserByEmail(email)!.id;

  return { call, clerk, signUp, idOf, ended, raw, db, clock };
}

describe('who may use the admin routes', () => {
  it('lets in only a signed-in administrator', async () => {
    const { call, signUp, idOf } = await start();
    const admin = await signUp(ADMIN);
    const user = await signUp(USER);
    const id = idOf(USER);
    const routes = [
      ['GET', '/api/admin/users?query=jonas'],
      ['POST', `/api/admin/users/${id}/block`],
      ['POST', `/api/admin/users/${id}/unblock`],
      ['POST', `/api/admin/users/${id}/sessions/end`],
      ['GET', '/api/admin/health'],
    ] as const;

    for (const [method, path] of routes) {
      const anonymous = await call(method, path);
      assert.equal(anonymous.status, 401, path);
      const plain = await call(method, path, {
        token: user,
        body: method === 'POST' ? { reason: 'x' } : undefined,
      });
      assert.equal(plain.status, 403, path);
      assert.equal(plain.body.code, 'forbidden');
    }
    assert.equal((await call('GET', '/api/admin/users?query=jonas', { token: admin })).status, 200);
    // The page learns the role from /me
    assert.equal((await call('GET', '/api/auth/me', { token: admin })).body.user?.role, 'admin');
    assert.equal((await call('GET', '/api/auth/me', { token: user })).body.user?.role, 'user');
  });

  it('stops at once when the role is taken away', async () => {
    const { call, signUp, db } = await start();
    const admin = await signUp(ADMIN);
    assert.equal((await call('GET', '/api/admin/users?query=a', { token: admin })).status, 200);
    // What the server does at its next start without the address in ADMIN_EMAILS
    assert.deepEqual(db.syncAdmins([]), { demoted: 1, promoted: 0 });
    assert.equal((await call('GET', '/api/admin/users?query=a', { token: admin })).status, 403);
  });
});

describe('admin routes', () => {
  it('finds accounts by a part of the address', async () => {
    const { call, signUp } = await start();
    const admin = await signUp(ADMIN);
    await signUp(USER);
    await signUp('jonas_2@vu.lt');

    const found = await call('GET', '/api/admin/users?query=%20JONAS%20', { token: admin });
    assert.equal(found.status, 200);
    assert.deepEqual(
      found.body.users?.map((u) => [u.email, u.role, u.bannedAt, u.sessions]),
      [
        [USER, 'user', null, 1],
        ['jonas_2@vu.lt', 'user', null, 1],
      ]
    );
    // "_" and "%" are letters, not wildcards
    const exact = await call('GET', '/api/admin/users?query=jonas_', { token: admin });
    assert.deepEqual(
      exact.body.users?.map((u) => u.email),
      ['jonas_2@vu.lt']
    );
    assert.deepEqual(
      (await call('GET', '/api/admin/users?query=%25', { token: admin })).body.users,
      []
    );
    assert.equal((await call('GET', '/api/admin/users', { token: admin })).status, 400);
    assert.equal((await call('GET', '/api/admin/users?query=', { token: admin })).status, 400);
  });

  it('shows an account deleted in Clerk with deletedAt, and can still block it', async () => {
    const { call, signUp, idOf, db } = await start();
    const admin = await signUp(ADMIN);
    await signUp(USER);
    db.markAccountDeleted(idOf(USER), 123);

    const found = await call('GET', '/api/admin/users?query=jonas', { token: admin });
    assert.deepEqual(
      found.body.users?.map((u) => [u.email, u.deletedAt]),
      [[USER, 123]]
    );
    // Blocked while deleted: if the person signs up again with this address, it holds
    const blocked = await call('POST', `/api/admin/users/${idOf(USER)}/block`, {
      token: admin,
      body: { reason: 'spam' },
    });
    assert.equal(blocked.status, 200);
    assert.equal(blocked.body.user?.deletedAt, 123);
    assert.equal(typeof blocked.body.user?.bannedAt, 'number');
    const admins = await call('GET', '/api/admin/users?query=admin', { token: admin });
    assert.equal(admins.body.users?.[0].deletedAt, null);
  });

  it('blocks an account: revokes its sessions, denies access, and unblocking brings it back', async () => {
    const { call, clerk, signUp, idOf, ended, db } = await start();
    const admin = await signUp(ADMIN);
    const user = await signUp(USER);
    const id = idOf(USER);
    assert.equal((await call('GET', '/api/canvas', { token: user })).status, 200);

    const noReason = await call('POST', `/api/admin/users/${id}/block`, {
      token: admin,
      body: {},
    });
    assert.equal(noReason.status, 400);

    const blocked = await call('POST', `/api/admin/users/${id}/block`, {
      token: admin,
      body: { reason: ' Drew over the faculty logo ' },
    });
    assert.equal(blocked.status, 200);
    assert.equal(blocked.body.user?.email, USER);
    assert.ok(blocked.body.user?.bannedAt);
    assert.equal(blocked.body.user?.banReason, 'Drew over the faculty logo');
    // Revoked in Clerk before the answer
    assert.equal(blocked.body.user?.sessions, 0);
    assert.equal(await clerk.countActiveSessions!(clerk.clerkIdOf(USER)!), 0);
    // The live connections of the user are told to close
    assert.deepEqual(ended, [{ userId: id }]);

    // Old token was revoked by Clerk and even a fresh Clerk session is refused with 403 banned
    assert.equal((await call('GET', '/api/canvas', { token: user })).status, 401);
    const freshToken = clerk.signIn(USER);
    const refused = await call('GET', '/api/auth/me', { token: freshToken });
    assert.equal(refused.status, 403);
    assert.equal(refused.body.code, 'banned');

    const unblocked = await call('POST', `/api/admin/users/${id}/unblock`, { token: admin });
    assert.equal(unblocked.status, 200);
    assert.equal(unblocked.body.user?.bannedAt, null);
    // The fresh session Clerk kept while the account was blocked
    assert.equal(unblocked.body.user?.sessions, 1);
    assert.equal((await call('GET', '/api/auth/me', { token: freshToken })).status, 200);

    const adminId = idOf(ADMIN);
    assert.deepEqual(
      db.getAdminLog(10).map((row) => [row.admin_id, row.action, row.target_user_id, row.details]),
      [
        [adminId, 'unblock', id, null],
        [adminId, 'block', id, 'Drew over the faculty logo'],
      ]
    );
  });

  it('signs every browser of an account out', async () => {
    const { call, clerk, signUp, idOf, ended, db } = await start();
    const admin = await signUp(ADMIN);
    const first = await signUp(USER);
    const second = clerk.signIn(USER);
    const id = idOf(USER);

    const before = await call('GET', '/api/admin/users?query=jonas', { token: admin });
    assert.equal(before.body.users?.[0]?.sessions, 2);

    const res = await call('POST', `/api/admin/users/${id}/sessions/end`, { token: admin });
    assert.equal(res.status, 200);
    assert.equal(res.body.ended, 2);
    assert.equal(res.body.user?.sessions, 0);
    assert.deepEqual(ended, [{ userId: id }]);
    assert.equal((await call('GET', '/api/canvas', { token: first })).status, 401);
    assert.equal((await call('GET', '/api/canvas', { token: second })).status, 401);
    // Not a block: a new session works
    const again = clerk.signIn(USER);
    assert.equal((await call('GET', '/api/canvas', { token: again })).status, 200);
    assert.equal(db.getAdminLog(1)[0]?.action, 'end_sessions');
    // Only the new one is left to end
    const twice = await call('POST', `/api/admin/users/${id}/sessions/end`, { token: admin });
    assert.equal(twice.body.ended, 1);
  });

  it('refuses to block an administrator and answers 404 for what is not an account', async () => {
    const { call, signUp, idOf, db } = await start();
    const admin = await signUp(ADMIN);
    const self = await call('POST', `/api/admin/users/${idOf(ADMIN)}/block`, {
      token: admin,
      body: { reason: 'oops' },
    });
    assert.equal(self.status, 400);
    assert.match(self.body.error ?? '', /ADMIN_EMAILS/);
    assert.equal((await call('GET', '/api/auth/me', { token: admin })).status, 200);

    // User 0 of the seed scripts, an unknown id, something that is not an id
    for (const id of ['0', '999', 'abc', '1e3']) {
      for (const action of ['block', 'unblock', 'sessions/end']) {
        const res = await call('POST', `/api/admin/users/${id}/${action}`, {
          token: admin,
          body: { reason: 'x' },
        });
        assert.equal(res.status, 404, `${id} ${action}`);
        assert.equal(res.body.code, 'not_found');
      }
    }
    assert.equal(db.getAdminLog(10).length, 0);
  });
});

describe('GET /api/admin/health', () => {
  it('shows the administrators everything the monitor knows, the error messages too', async () => {
    const failure = {
      at: 1_000_000_000_000 - 1000,
      message: 'SQLITE_FULL: database or disk is full',
    };
    const report: ServerHealth = {
      startedAt: 1,
      uptimeSeconds: 60,
      node: 'v24.0.0',
      memory: { rss: 1, heapUsed: 1, heapTotal: 1, external: 1, arrayBuffers: 1, limit: null },
      eventLoop: { windowSeconds: 60, p50Ms: 0, p99Ms: 1, maxMs: 2 },
      disk: null,
      database: { bytes: 4096, walBytes: 0 },
      canvas: {
        lastEventId: 0,
        lastEventAt: null,
        savedUpTo: 0,
        savedAt: null,
        unsavedEvents: 0,
        lastSaveError: null,
      },
      writes: { failures: 1, lastFailure: failure },
      start: { canvasLoadMs: 1, canvasReplayedEvents: 0 },
      clerkWebhook: false,
    };
    const { call, signUp } = await start(
      {},
      { commit: 'abc1234', health: { report: () => report, noteWriteFailure: () => {} } }
    );
    const admin = await signUp(ADMIN);
    const answer = await call('GET', '/api/admin/health', { token: admin });
    assert.equal(answer.status, 200);
    assert.deepEqual(answer.body, {
      success: true,
      status: 'degraded',
      warnings: ['writes_failing'],
      commit: 'abc1234',
      DB: { status: 'ok', latencyMs: (answer.body as { DB: { latencyMs: string } }).DB.latencyMs },
      WS: {},
      ...report,
    });
  });
});

describe('admin routes when Clerk fails', () => {
  it('shows sessions as null when Clerk fails or does not answer in time', async () => {
    const { call, clerk, signUp } = await start({ clerkTimeoutMs: 50 });
    const admin = await signUp(ADMIN);
    await signUp(USER);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});

    for (const how of ['error', 'hang'] as const) {
      clerk.breakApi(how);
      const found = await call('GET', '/api/admin/users?query=vu.lt', { token: admin });
      assert.equal(found.status, 200, how);
      assert.deepEqual(
        found.body.users?.map((u) => [u.email, u.sessions]),
        [
          [ADMIN, null],
          [USER, null],
        ],
        how
      );
    }
    // One line per search, naming the accounts
    assert.equal(log.mock.calls.length, 2);
    assert.match(String(log.mock.calls[0]?.[0]), /Could not count the Clerk sessions of user/);
  });

  it('answers 502 to sessions/end and still closes the live connections', async () => {
    const { call, clerk, signUp, idOf, ended, db } = await start({ clerkTimeoutMs: 50 });
    const admin = await signUp(ADMIN);
    const user = await signUp(USER);
    const id = idOf(USER);
    vi.spyOn(console, 'error').mockImplementation(() => {});

    for (const how of ['error', 'hang'] as const) {
      clerk.breakApi(how);
      const res = await call('POST', `/api/admin/users/${id}/sessions/end`, { token: admin });
      assert.equal(res.status, 502, how);
      assert.equal(res.body.success, false);
      assert.equal(res.body.code, 'clerk_unavailable');
    }
    assert.deepEqual(ended, [{ userId: id }, { userId: id }]);
    // The admin did act: both attempts are in the log
    assert.deepEqual(
      db.getAdminLog(10).map((row) => row.action),
      ['end_sessions', 'end_sessions']
    );
    // Clerk kept the session; once it works again, a repeat ends it
    assert.equal((await call('GET', '/api/canvas', { token: user })).status, 200);
    clerk.breakApi(false);
    const retry = await call('POST', `/api/admin/users/${id}/sessions/end`, { token: admin });
    assert.equal(retry.status, 200);
    assert.equal(retry.body.ended, 1);
    assert.equal((await call('GET', '/api/canvas', { token: user })).status, 401);
  });

  it('answers 502 to a block, which is in force all the same', async () => {
    const { call, clerk, signUp, idOf, ended, db } = await start();
    const admin = await signUp(ADMIN);
    const user = await signUp(USER);
    const id = idOf(USER);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    clerk.breakApi('error');

    const res = await call('POST', `/api/admin/users/${id}/block`, {
      token: admin,
      body: { reason: 'spam' },
    });
    assert.equal(res.status, 502);
    assert.equal(res.body.code, 'clerk_unavailable');
    assert.match(res.body.error ?? '', new RegExp(`/api/admin/users/${id}/sessions/end`));
    assert.deepEqual(ended, [{ userId: id }]);
    assert.ok(db.findUserByEmail(USER)?.banned_at);
    // The Clerk session is still there, but the account is refused
    const refused = await call('GET', '/api/canvas', { token: user });
    assert.equal(refused.status, 403);
    assert.equal(refused.body.code, 'banned');
  });
});

describe('an account not linked to Clerk', () => {
  // A row left from the password sign-in: an address, no clerk_user_id
  async function withLegacyAccount() {
    const started = await start();
    const admin = await started.signUp(ADMIN);
    const legacy = started.raw
      .prepare(
        `INSERT INTO users (email, password_hash, created_at, verified_at)
           VALUES ('old@vu.lt', 'hash', 1000, 1000) RETURNING id`
      )
      .get() as { id: number };
    assert.equal(started.db.findUserByEmail('old@vu.lt')?.clerk_user_id, null);
    return { ...started, admin, id: legacy.id };
  }

  it('has sessions null and is not asked about in Clerk', async () => {
    const { call, clerk, admin } = await withLegacyAccount();
    const calls = clerk.apiCalls;
    const found = await call('GET', '/api/admin/users?query=old', { token: admin });
    assert.deepEqual(
      found.body.users?.map((u) => [u.email, u.sessions]),
      [['old@vu.lt', null]]
    );
    assert.equal(clerk.apiCalls, calls);
  });

  it('ends no sessions and blocks without Clerk', async () => {
    const { call, clerk, admin, id, ended } = await withLegacyAccount();
    const calls = clerk.apiCalls;
    const res = await call('POST', `/api/admin/users/${id}/sessions/end`, { token: admin });
    assert.equal(res.status, 200);
    assert.equal(res.body.ended, 0);
    assert.equal(res.body.user?.sessions, null);

    const blocked = await call('POST', `/api/admin/users/${id}/block`, {
      token: admin,
      body: { reason: 'spam' },
    });
    assert.equal(blocked.status, 200);
    assert.equal(blocked.body.user?.sessions, null);
    assert.ok(blocked.body.user?.bannedAt);
    assert.deepEqual(ended, [{ userId: id }, { userId: id }]);
    assert.equal(clerk.apiCalls, calls);
  });
});

describe('adminEmailsFromEnv', () => {
  it('reads a comma-separated list, lower-cased and without repeats', () => {
    assert.deepEqual(adminEmailsFromEnv({}), []);
    assert.deepEqual(adminEmailsFromEnv({ ADMIN_EMAILS: ' ' }), []);
    assert.deepEqual(
      adminEmailsFromEnv({ ADMIN_EMAILS: ' Admin@MIF.vu.lt, second@vu.lt ,admin@mif.vu.lt' }),
      ['admin@mif.vu.lt', 'second@vu.lt']
    );
  });

  it('stops the server at start on an entry that is not an address', () => {
    for (const value of ['admin', 'admin@vu.lt,', 'admin@vu.lt;second@vu.lt']) {
      assert.throws(
        () => adminEmailsFromEnv({ ADMIN_EMAILS: value }),
        /Invalid ADMIN_EMAILS/,
        value
      );
    }
  });
});
