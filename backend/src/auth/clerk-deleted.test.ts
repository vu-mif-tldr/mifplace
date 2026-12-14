import assert from 'node:assert/strict';
import { createHmac, randomBytes } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterEach, describe, it, vi } from 'vitest';
import Database from 'better-sqlite3';
import { MIGRATIONS_DIR, MifDb, loadMigrations, migrate } from '@mifplace/db';
import { createApp } from '../app.js';
import type { RateLimits } from '../rate-limits.js';
import { WEBHOOK_BODY_LIMIT } from '../request-limits.js';
import type { ClerkClient } from '@clerk/express';
import { createClerkProvider, type AuthOptions, type SessionsEnded } from './clerk.js';
import { createFakeClerk } from './clerk.test.js';
import { forgetUsersDeletedInClerk, type ClerkUserDirectory } from './clerk-deleted.js';
import { serializeCanvas } from '../canvas-state.js';

// An account deleted in Clerk: the webhook with real Svix signatures (the bytes of the body,
// checked by @clerk/express itself), and the check at start against a fake Clerk.

const SECRET = `whsec_${randomBytes(24).toString('base64')}`;
const OTHER_SECRET = `whsec_${randomBytes(24).toString('base64')}`;

// What Clerk (Svix) sends: base64 HMAC-SHA256 of "<id>.<timestamp>.<body>", with the secret's
// bytes after "whsec_" as the key
function svixHeaders(
  body: string,
  { secret = SECRET, id = `msg_${randomBytes(8).toString('hex')}`, timestamp = Date.now() } = {}
): Record<string, string> {
  const seconds = String(Math.floor(timestamp / 1000));
  const key = Buffer.from(secret.slice('whsec_'.length), 'base64');
  const signature = createHmac('sha256', key).update(`${id}.${seconds}.${body}`).digest('base64');
  return { 'svix-id': id, 'svix-timestamp': seconds, 'svix-signature': `v1,${signature}` };
}

function userDeleted(clerkUserId: string | undefined): string {
  // As Clerk sends it, with the spacing a re-serialization would lose
  return JSON.stringify(
    {
      data: { deleted: true, ...(clerkUserId && { id: clerkUserId }), object: 'user' },
      event_attributes: { http_request: { client_ip: '', user_agent: '' } },
      instance_id: 'ins_test',
      object: 'event',
      timestamp: Date.now(),
      type: 'user.deleted',
    },
    null,
    2
  );
}

// What the webhook wrote to the log (the migrations of the test database write there too)
function webhookLines(log: { mock: { calls: unknown[][] } }): string[] {
  return log.mock.calls
    .map((args) => args.join(' '))
    .filter((line) => line.startsWith('Clerk webhook'));
}

function memoryDb(): MifDb {
  const raw = new Database(':memory:');
  raw.pragma('foreign_keys = ON');
  migrate(raw, loadMigrations(MIGRATIONS_DIR));
  return new MifDb(raw);
}

let server: Server | undefined;
let mif: MifDb | undefined;

afterEach(() => {
  server?.close();
  server = undefined;
  mif?.close();
  mif = undefined;
  vi.restoreAllMocks();
});

async function start(
  options: Partial<AuthOptions> = { webhookSigningSecret: SECRET },
  rateLimits: Partial<RateLimits> = {}
) {
  mif = memoryDb();
  const clerk = createFakeClerk();
  const ended: SessionsEnded[] = [];
  const app = createApp({
    canvasSize: { width: 4, height: 4 },
    palette: [{ id: 0, color: '#000000' }],
    checkDbHealth: () => {},
    getCanvasSnapshot: () => serializeCanvas({ pixels: [], eventId: 0, timestamp: 0 }),
    appendEvent: () => 1,
    rateLimits,
    auth: {
      store: mif,
      emailDomains: ['vu.lt'],
      clerk,
      onSessionsEnded: (which) => ended.push(which),
      ...options,
    },
  });
  server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server!.once('listening', resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  async function post(body: string, headers: Record<string, string> = svixHeaders(body)) {
    const res = await fetch(`${base}/api/webhooks/clerk`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body,
    });
    return { status: res.status, body: (await res.json()) as { success: boolean; error?: string } };
  }

  // GET /api/auth/me as a user who signed in through Clerk: makes or finds the local row
  async function me(email: string, clerkUserId: string) {
    const token = clerk.signIn(email, clerkUserId);
    const res = await fetch(`${base}/api/auth/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    return { status: res.status, body: (await res.json()) as { code?: string } };
  }

  async function signedIn(email: string, clerkUserId: string) {
    assert.equal((await me(email, clerkUserId)).status, 200);
    return mif!.findUserByClerkId(clerkUserId)!;
  }

  return { post, me, signedIn, ended, db: mif, base };
}

describe('POST /api/webhooks/clerk', () => {
  it('marks the account of a user deleted in Clerk and closes its live connections', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const { post, signedIn, ended, db } = await start();
    const jonas = await signedIn('jonas@mif.stud.vu.lt', 'user_jonas');
    const ona = await signedIn('ona@mif.stud.vu.lt', 'user_ona');

    const res = await post(userDeleted('user_jonas'));
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { success: true });

    // Nothing erased: the same row, address and Clerk id, now with the mark
    const row = db.findUserByClerkId('user_jonas')!;
    assert.equal(row.id, jonas.id);
    assert.equal(row.email, 'jonas@mif.stud.vu.lt');
    assert.equal(typeof row.deleted_at, 'number');
    assert.equal(db.listClerkUsers().length, 1);
    // Somebody else is not touched
    assert.equal(db.findUserByClerkId('user_ona')?.deleted_at, null);
    assert.equal(ona.deleted_at, null);
    assert.deepEqual(ended, [{ userId: jonas.id }]);
    // The log names the local id, never the address or the Clerk id
    assert.deepEqual(webhookLines(log), [
      `Clerk webhook: user ${jonas.id} was deleted in Clerk, the account is marked deleted`,
    ]);
  });

  it('brings a deleted account back, block included, when the person signs up again', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { post, me, signedIn, db } = await start();
    const jonas = await signedIn('jonas@mif.stud.vu.lt', 'user_jonas');
    const ona = await signedIn('ona@mif.stud.vu.lt', 'user_ona');
    db.blockUser(ona.id, jonas.id, 'spam');
    await post(userDeleted('user_jonas'));
    await post(userDeleted('user_ona'));

    // A new Clerk account with Ona's address: her old row again, active, with its pixels
    assert.equal((await me('ona@mif.stud.vu.lt', 'user_ona_2')).status, 200);
    const back = db.findUserByClerkId('user_ona_2')!;
    assert.equal(back.id, ona.id);
    assert.equal(back.deleted_at, null);
    // Jonas was blocked: deleting the Clerk account and signing up again does not lift it
    const blocked = await me('jonas@mif.stud.vu.lt', 'user_jonas_2');
    assert.equal(blocked.status, 403);
    assert.equal(blocked.body.code, 'banned');
    assert.equal(db.findUserByClerkId('user_jonas_2')?.id, jonas.id);
  });

  it('refuses a request whose signature does not match, and changes nothing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { post, signedIn, ended, db } = await start();
    await signedIn('jonas@mif.stud.vu.lt', 'user_jonas');
    const body = userDeleted('user_jonas');
    const refused = { success: false, error: 'Invalid webhook signature' };

    // Signed with another secret
    assert.deepEqual(await post(body, svixHeaders(body, { secret: OTHER_SECRET })), {
      status: 400,
      body: refused,
    });
    // The right secret, but another body than the one signed (the id of somebody else)
    const signedForOther = svixHeaders(userDeleted('user_ona'));
    assert.equal((await post(body, signedForOther)).status, 400);
    // The same JSON with other spacing: the bytes count, not what they mean
    const compact = JSON.stringify(JSON.parse(body));
    assert.equal((await post(compact, svixHeaders(body))).status, 400);
    // A recorded request sent again later than Svix allows (5 minutes)
    const old = svixHeaders(body, { timestamp: Date.now() - 10 * 60 * 1000 });
    assert.equal((await post(body, old)).status, 400);
    // No signature at all
    assert.equal((await post(body, {})).status, 400);

    assert.notEqual(db.findUserByClerkId('user_jonas'), undefined);
    assert.deepEqual(ended, []);
    // A wrong secret in app.env shows in the log; once a minute per address, not per request
    assert.equal(warn.mock.calls.length, 1);
    assert.match(
      String(warn.mock.calls[0][1]),
      /^Refused 400 POST \/api\/webhooks\/clerk: webhook signature, ip /
    );
  });

  it('answers 200 for a Clerk user without an account here, and for the same event again', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const { post, signedIn, ended, db } = await start();
    const jonas = await signedIn('jonas@mif.stud.vu.lt', 'user_jonas');

    // Never signed in here: nothing to mark, but no error that Clerk would retry
    assert.deepEqual(await post(userDeleted('user_unknown')), {
      status: 200,
      body: { success: true },
    });
    assert.equal(db.findUserByClerkId('user_jonas')?.id, jonas.id);

    // Clerk delivers at least once: the same event (same svix-id) a second time
    const body = userDeleted('user_jonas');
    const headers = svixHeaders(body);
    assert.equal((await post(body, headers)).status, 200);
    const markedAt = db.findUserByClerkId('user_jonas')!.deleted_at;
    assert.equal(typeof markedAt, 'number');
    assert.equal((await post(body, headers)).status, 200);
    // The second one changes nothing, not even the time of the mark
    assert.equal(db.findUserByClerkId('user_jonas')!.deleted_at, markedAt);
    // The live connections were closed once, by the first one
    assert.deepEqual(ended, [{ userId: jonas.id }]);
    assert.equal(webhookLines(log).length, 3);
  });

  it('answers other events without doing anything, and refuses user.deleted without an id', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const { post, signedIn, ended, db } = await start();
    await signedIn('jonas@mif.stud.vu.lt', 'user_jonas');

    const created = JSON.stringify({
      data: { id: 'user_jonas', object: 'user' },
      object: 'event',
      type: 'user.created',
    });
    assert.equal((await post(created)).status, 200);
    assert.deepEqual(await post(userDeleted(undefined)), {
      status: 400,
      body: { success: false, error: 'user.deleted without a user id' },
    });
    assert.notEqual(db.findUserByClerkId('user_jonas'), undefined);
    assert.deepEqual(ended, []);
  });

  it('needs no session and comes from anywhere, but has its own rate limit', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    // The session routes' shared limit is 1: the webhook does not count towards it
    const { post } = await start(undefined, { webhookPerMinute: 2, sessionPerMinute: 1 });
    const body = userDeleted('user_unknown');
    // An Origin of another site would be refused on a session route (403)
    assert.equal(
      (await post(body, { ...svixHeaders(body), Origin: 'https://svix.com' })).status,
      200
    );
    assert.equal((await post(body)).status, 200);
    const third = await post(body);
    assert.equal(third.status, 429);
  });

  it('refuses a body above its limit with 413', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { post } = await start();
    const body = JSON.stringify({
      type: 'user.updated',
      data: { pad: 'x'.repeat(WEBHOOK_BODY_LIMIT) },
    });
    const res = await post(body);
    assert.equal(res.status, 413);
    assert.equal(res.body.error, 'Request body too large');
  });

  it('does not exist without CLERK_WEBHOOK_SIGNING_SECRET', async () => {
    const { post, signedIn, db } = await start({});
    await signedIn('jonas@mif.stud.vu.lt', 'user_jonas');
    // An /api route like any other: closed without a session
    const res = await post(userDeleted('user_jonas'));
    assert.equal(res.status, 401);
    assert.notEqual(db.findUserByClerkId('user_jonas'), undefined);
  });
});

// A Clerk that lists only some users, as the Backend API's user list does
function fakeDirectory(
  exist: Iterable<string>,
  { unlisted = [] as string[], fail = undefined as Error | undefined } = {}
) {
  const users = new Set(exist);
  const batches: string[][] = [];
  const lookups: string[] = [];
  const directory: ClerkUserDirectory = {
    async listedUserIds(ids) {
      if (fail) throw fail;
      batches.push([...ids]);
      return new Set(ids.filter((id) => users.has(id) && !unlisted.includes(id)));
    },
    async userExists(id) {
      lookups.push(id);
      return users.has(id);
    },
  };
  return { directory, batches, lookups };
}

describe('forgetUsersDeletedInClerk (the check at start)', () => {
  function setup(count: number) {
    mif = memoryDb();
    const ids = Array.from({ length: count }, (_, i) => `user_${i + 1}`);
    const rows = ids.map((id, i) => mif!.upsertClerkUser(id, `student${i + 1}@vu.lt`, 1000));
    return { db: mif, ids, rows };
  }

  it('marks the accounts Clerk no longer has, asking in batches', async () => {
    const { db, ids, rows } = setup(5);
    const { directory, batches, lookups } = fakeDirectory(['user_1', 'user_3', 'user_5']);
    const ended: SessionsEnded[] = [];
    const lines: string[] = [];

    const marked = await forgetUsersDeletedInClerk({
      store: db,
      clerk: directory,
      onSessionsEnded: (which) => ended.push(which),
      batchSize: 2,
      log: (line) => lines.push(line),
    });

    assert.deepEqual(marked, [rows[1].id, rows[3].id]);
    assert.deepEqual(batches, [ids.slice(0, 2), ids.slice(2, 4), ids.slice(4)]);
    // Only the ones missing from the list are asked about one by one
    assert.deepEqual(lookups, ['user_2', 'user_4']);
    assert.equal(typeof db.findUserByClerkId('user_2')?.deleted_at, 'number');
    assert.equal(typeof db.findUserByEmail('student4@vu.lt')?.deleted_at, 'number');
    assert.equal(db.findUserByClerkId('user_1')?.deleted_at, null);
    assert.equal(db.listClerkUsers().length, 3);
    assert.deepEqual(ended, [{ userId: rows[1].id }, { userId: rows[3].id }]);
    assert.deepEqual(lines, [
      `Clerk accounts: 5 checked, 2 deleted in Clerk and marked deleted here (users ${rows[1].id}, ${rows[3].id})`,
    ]);

    // The next start finds nothing more to do
    const again = await forgetUsersDeletedInClerk({ store: db, clerk: directory, log: () => {} });
    assert.deepEqual(again, []);
  });

  it('keeps a user the list does not show yet but Clerk has', async () => {
    const { db } = setup(2);
    // user_2 signed up moments ago: not in the list yet, but it exists
    const { directory, lookups } = fakeDirectory(['user_1', 'user_2'], { unlisted: ['user_2'] });
    const lines: string[] = [];
    assert.deepEqual(
      await forgetUsersDeletedInClerk({ store: db, clerk: directory, log: (l) => lines.push(l) }),
      []
    );
    assert.deepEqual(lookups, ['user_2']);
    assert.equal(db.listClerkUsers().length, 2);
    assert.deepEqual(lines, ['Clerk accounts: 2 checked, none deleted in Clerk']);
  });

  it('changes nothing and logs one line when Clerk does not answer', async () => {
    const { db } = setup(2);
    const { directory } = fakeDirectory([], { fail: new Error('fetch failed\n  at somewhere') });
    const lines: string[] = [];
    const result = await forgetUsersDeletedInClerk({
      store: db,
      clerk: directory,
      log: (line) => lines.push(line),
    });
    assert.equal(result, undefined);
    assert.equal(db.listClerkUsers().length, 2);
    assert.deepEqual(lines, [
      'Clerk accounts: not checked, Clerk did not answer (fetch failed at somewhere)',
    ]);

    // An error of the Backend API has an empty message: its status and codes say what happened
    const apiError = Object.assign(new Error(''), {
      status: 401,
      errors: [{ code: 'clerk_key_invalid', message: 'The provided Clerk Secret Key is invalid.' }],
    });
    const { directory: refusing } = fakeDirectory([], { fail: apiError });
    lines.length = 0;
    await forgetUsersDeletedInClerk({ store: db, clerk: refusing, log: (l) => lines.push(l) });
    assert.deepEqual(lines, [
      'Clerk accounts: not checked, Clerk did not answer (401 clerk_key_invalid)',
    ]);
  });

  it('stops when one lookup fails, before marking anything', async () => {
    const { db } = setup(3);
    const { directory } = fakeDirectory(['user_1']);
    directory.userExists = async (id) => {
      if (id === 'user_3') throw new Error('Too Many Requests');
      return false;
    };
    const lines: string[] = [];
    assert.equal(
      await forgetUsersDeletedInClerk({ store: db, clerk: directory, log: (l) => lines.push(l) }),
      undefined
    );
    // user_2 was found deleted before the failure, but is not marked on half an answer
    assert.equal(db.listClerkUsers().length, 3);
    assert.equal(lines.length, 1);
  });

  it('does not throw when the database fails while marking', async () => {
    const { db, rows } = setup(3);
    const { directory } = fakeDirectory(['user_1']);
    const store = {
      findUserByClerkId: (id: string) => db.findUserByClerkId(id),
      listClerkUsers: () => db.listClerkUsers(),
      markAccountDeleted: (userId: number) => {
        if (userId === rows[2].id) throw new Error('The database connection is not open');
        return db.markAccountDeleted(userId);
      },
    };
    const lines: string[] = [];
    const marked = await forgetUsersDeletedInClerk({
      store,
      clerk: directory,
      log: (l) => lines.push(l),
    });
    assert.deepEqual(marked, [rows[1].id]);
    assert.deepEqual(lines, [
      'Clerk accounts: stopped after marking 1 (The database connection is not open)',
    ]);
  });

  it('changes nothing when not a single user is found (keys of another Clerk instance)', async () => {
    const { db } = setup(3);
    const { directory } = fakeDirectory([]);
    const lines: string[] = [];
    assert.equal(
      await forgetUsersDeletedInClerk({ store: db, clerk: directory, log: (l) => lines.push(l) }),
      undefined
    );
    assert.equal(db.listClerkUsers().length, 3);
    assert.match(
      lines[0],
      /^Clerk accounts: none of the 3 stored here exist in Clerk, nothing changed/
    );
  });

  it('asks Clerk nothing when no account is linked to Clerk', async () => {
    mif = memoryDb();
    const { directory, batches } = fakeDirectory([]);
    const lines: string[] = [];
    assert.deepEqual(
      await forgetUsersDeletedInClerk({ store: mif, clerk: directory, log: (l) => lines.push(l) }),
      []
    );
    assert.deepEqual(batches, []);
    assert.deepEqual(lines, ['Clerk accounts: none stored here, nothing to check']);
  });
});

describe('createClerkProvider as the directory of the check', () => {
  // Only the two calls the check makes, as the Backend API answers them
  function stubClient(existing: string[], getUserError?: { status: number }) {
    const listed: unknown[] = [];
    const client = {
      users: {
        async getUserListWithoutCount(params: unknown) {
          listed.push(params);
          const { userId = [] } = params as { userId?: string[] };
          return { data: userId.filter((id) => existing.includes(id)).map((id) => ({ id })) };
        },
        async getUser(id: string) {
          if (getUserError) throw Object.assign(new Error('Clerk error'), getUserError);
          if (existing.includes(id)) return { id };
          throw Object.assign(new Error('Not Found'), { status: 404 });
        },
      },
    };
    return { client: client as unknown as ClerkClient, listed };
  }

  it('lists a batch with one request and reads a single user directly', async () => {
    const { client, listed } = stubClient(['user_1']);
    const provider = createClerkProvider({ client });
    assert.deepEqual(await provider.listedUserIds(['user_1', 'user_2']), new Set(['user_1']));
    assert.deepEqual(listed, [{ userId: ['user_1', 'user_2'], limit: 2 }]);
    assert.deepEqual(await provider.listedUserIds([]), new Set());
    assert.equal(listed.length, 1);
    assert.equal(await provider.userExists('user_1'), true);
    assert.equal(await provider.userExists('user_2'), false);
  });

  it('counts only a 404 as deleted: any other error stops the check', async () => {
    const { client } = stubClient([], { status: 429 });
    const provider = createClerkProvider({ client });
    await assert.rejects(provider.userExists('user_1'), /Clerk error/);
  });
});
