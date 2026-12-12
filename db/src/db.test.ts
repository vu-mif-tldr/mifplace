import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it } from 'vitest';
import Database from 'better-sqlite3';
import {
  CooldownError,
  LockedError,
  MifDb,
  RequestIdReusedError,
  MomentOutOfRangeError,
  UnknownEventError,
  openDb,
  resolveDbPath,
} from './db.js';
import { REPO_ROOT } from './env.js';
import { MIGRATIONS_DIR, loadMigrations, migrate } from './migrate.js';

function tmpDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'mifplace-test-'));
}

describe('resolveDbPath', () => {
  it('resolves DB_PATH against the repository root and throws when it is not set', () => {
    const saved = process.env.DB_PATH;
    try {
      process.env.DB_PATH = '/x/y.db';
      assert.equal(resolveDbPath(), path.resolve('/x/y.db'));

      process.env.DB_PATH = './data/y.db';
      assert.equal(resolveDbPath(), path.join(REPO_ROOT, 'data', 'y.db'));

      delete process.env.DB_PATH;
      assert.throws(() => resolveDbPath(), /DB_PATH must be set/);

      process.env.DB_PATH = '';
      assert.throws(() => resolveDbPath(), /DB_PATH must be set/);
    } finally {
      if (saved === undefined) delete process.env.DB_PATH;
      else process.env.DB_PATH = saved;
    }
  });
});

describe('openDb', () => {
  it('does not create a missing file or directory', () => {
    const dir = tmpDir();
    const file = path.join(dir, 'sub', 't.db');
    assert.throws(() => openDb(file), /Database file not found/);
    assert.equal(fs.existsSync(path.dirname(file)), false);

    fs.mkdirSync(path.dirname(file));
    new Database(file).close();
    openDb(file).close();
    fs.rmSync(dir, { recursive: true });
  });
});

describe('openDb / MifDb', () => {
  it('sets pragmas and stores events', () => {
    const dir = tmpDir();
    const file = path.join(dir, 'sub', 't.db');
    fs.mkdirSync(path.dirname(file));
    new Database(file).close();
    const db = openDb(file);
    assert.equal(db.pragma('journal_mode', { simple: true }), 'wal');
    assert.equal(db.pragma('busy_timeout', { simple: true }), 5000);
    assert.equal(db.pragma('foreign_keys', { simple: true }), 1);

    migrate(db, loadMigrations(MIGRATIONS_DIR));
    const mif = new MifDb(db);

    assert.deepEqual(mif.getCanvasSize(), { width: 128, height: 128 });
    // using a fixed 256*256 position to avoid depending on the canvas size, which is not set in this test
    // at the time of writing, there is no upper limit on the position, only a lower limit of 0, so this is
    // safe as of now
    const id = mif.appendEvent({ user_id: 0, color_id: 7, position: 256 * 256 }, 1000);
    assert.equal(mif.getLastEventId(), id);

    mif.appendEvent({ user_id: 0, color_id: 7, position: 5 }, 2000);
    mif.appendEvent({ user_id: 0, color_id: 4, position: 10 }, 3000);
    mif.appendEvent({ user_id: 0, color_id: 2, position: 5 }, 4000);

    assert.deepEqual(
      mif.getPixelHistory(5, 10).map((e) => e.color_id),
      [2, 7]
    );
    assert.deepEqual(
      mif.getPixelHistory(5, 1).map((e) => e.color_id),
      [2]
    );
    assert.deepEqual(mif.getPixelHistory(6, 10), []);

    assert.deepEqual(
      mif.getEventsAfter(id).map((e) => [e.position, e.color_id, e.timestamp]),
      [
        [5, 7, 2000],
        [10, 4, 3000],
        [5, 2, 4000],
      ]
    );

    // Catch-up reads: ids in (afterId, toId], and the timestamp of one event
    assert.deepEqual(
      mif.getEventsBetween(id, id + 2).map((e) => [e.id, e.timestamp]),
      [
        [id + 1, 2000],
        [id + 2, 3000],
      ]
    );
    assert.deepEqual(mif.getEventsBetween(id + 3, id + 3), []);
    assert.equal(mif.getEventTimestamp(id + 2), 3000);
    assert.equal(mif.getEventTimestamp(id + 99), undefined);

    assert.throws(() => mif.appendEvent({ user_id: -1, color_id: 7, position: 256 * 256 }, 1000));
    assert.throws(() => mif.appendEvent({ user_id: 0, color_id: -1, position: 256 * 256 }, 1000));
    assert.throws(() => mif.appendEvent({ user_id: 0, color_id: 7, position: -1 }, 1000));

    mif.close();
    fs.rmSync(dir, { recursive: true });
  });

  it('returns the palette', () => {
    const db = new Database(':memory:');
    migrate(db, loadMigrations(MIGRATIONS_DIR));
    const mifdb = new MifDb(db);

    // The order of the colors is not guaranteed, look them up by id
    const palette = mifdb.getPalette();
    assert.equal(palette.length, 16);
    assert.deepEqual(
      palette.find((c) => c.id === 0),
      { id: 0, color: '#000000' }
    );
    assert.deepEqual(
      palette.find((c) => c.id === 15),
      { id: 15, color: '#99D9EA' }
    );
    assert.deepEqual(
      palette.map(({ id }) => id).sort((a, b) => a - b),
      Array.from({ length: 16 }, (_, i) => i)
    );

    mifdb.close();
  });

  it('keeps only one positive integer canvas size', () => {
    const db = new Database(':memory:');
    migrate(db, loadMigrations(MIGRATIONS_DIR));
    const update = db.prepare('UPDATE canvas SET width = ?, height = ?');

    for (const [width, height] of [
      [0, 128],
      [128, 0],
      [-128, -128],
      [1.5, 128],
      ['abc', 128],
    ]) {
      assert.throws(() => update.run(width, height), `${width}x${height}`);
    }
    assert.throws(() => db.prepare('INSERT INTO canvas (width, height) VALUES (64, 64)').run());

    update.run(256, 64);
    assert.deepEqual(new MifDb(db).getCanvasSize(), { width: 256, height: 64 });
    db.close();
  });

  it('keeps palette color ids unique and non-negative', () => {
    const db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    migrate(db, loadMigrations(MIGRATIONS_DIR));
    const insert = db.prepare('INSERT INTO palette (color_id, text) VALUES (?, ?)');

    assert.throws(() => insert.run(-1, '#123456'), /CHECK constraint failed/);
    assert.throws(() => insert.run(0, '#123456'), /UNIQUE constraint failed/);
    assert.throws(() => insert.run('abc', '#123456'));

    // Without an id the next free one is taken, events can still reference palette
    const id = Number(
      db.prepare("INSERT INTO palette (text) VALUES ('#123456')").run().lastInsertRowid
    );
    assert.equal(id, 16);
    const mif = new MifDb(db);
    mif.appendEvent({ user_id: 0, color_id: id, position: 0 }, 1000);
    assert.throws(() => mif.appendEvent({ user_id: 0, color_id: 99, position: 0 }, 1000));
    mif.close();
  });
});

describe('MifDb waitlist', () => {
  function waitlistDb(): MifDb {
    const db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    migrate(db, loadMigrations(MIGRATIONS_DIR));
    return new MifDb(db);
  }
  const tokenA = 'a'.repeat(43);
  const tokenB = 'b'.repeat(43);

  it('keeps the token of an address that signs up again', () => {
    const mif = waitlistDb();
    const first = mif.addToWaitlist('jonas@mif.stud.vu.lt', tokenA, 1000);
    assert.equal(first.token, tokenA);
    assert.equal(first.confirmed_at, null);

    // Pending: the token stays, the confirmation period restarts
    const again = mif.addToWaitlist('jonas@mif.stud.vu.lt', tokenB, 2000);
    assert.equal(again.token, tokenA);
    assert.equal(again.created_at, 2000);

    // Confirmed: nothing changes
    assert.equal(mif.confirmWaitlist(tokenA, 0, 3000), true);
    const confirmed = mif.addToWaitlist('jonas@mif.stud.vu.lt', tokenB, 4000);
    assert.equal(confirmed.token, tokenA);
    assert.equal(confirmed.created_at, 2000);
    assert.equal(confirmed.confirmed_at, 3000);
    mif.close();
  });

  it('confirms by token once and not after the link expires', () => {
    const mif = waitlistDb();
    mif.addToWaitlist('a@vu.lt', tokenA, 1000);
    mif.addToWaitlist('b@vu.lt', tokenB, 1000);

    assert.equal(mif.confirmWaitlist('x'.repeat(43), 0, 2000), false);
    // b was created before the cutoff: expired
    assert.equal(mif.confirmWaitlist(tokenB, 1500, 2000), false);
    assert.equal(mif.confirmWaitlist(tokenA, 1000, 2000), true);
    // A second click is fine and keeps the first time, even after the cutoff
    assert.equal(mif.confirmWaitlist(tokenA, 5000, 6000), true);
    assert.equal(mif.addToWaitlist('a@vu.lt', tokenB, 7000).confirmed_at, 2000);
    mif.close();
  });

  it('removes by token and drops expired pending rows only', () => {
    const mif = waitlistDb();
    mif.addToWaitlist('a@vu.lt', tokenA, 1000);
    mif.addToWaitlist('b@vu.lt', tokenB, 1000);
    mif.confirmWaitlist(tokenA, 0, 1100);

    assert.equal(mif.removeExpiredWaitlist(2000), 1);
    assert.equal(mif.removeFromWaitlist(tokenB), false);
    assert.equal(mif.removeFromWaitlist(tokenA), true);
    assert.equal(mif.removeFromWaitlist(tokenA), false);
    mif.close();
  });

  it('rejects addresses that are not lower case and short tokens', () => {
    const mif = waitlistDb();
    assert.throws(() => mif.addToWaitlist('Jonas@vu.lt', tokenA), /CHECK constraint failed/);
    assert.throws(() => mif.addToWaitlist('a@vu.lt', 'short'), /CHECK constraint failed/);
    mif.close();
  });
});

describe('MifDb accounts', () => {
  function accountsDb(): { mif: MifDb; db: Database.Database } {
    const db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    migrate(db, loadMigrations(MIGRATIONS_DIR));
    return { mif: new MifDb(db), db };
  }
  const hash = (c: string) => c.repeat(64);
  const DAY = 24 * 60 * 60 * 1000;

  it('migration 007 keeps the old users as system users and their events', () => {
    const db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    const migrations = loadMigrations(MIGRATIONS_DIR);
    migrate(
      db,
      migrations.filter((m) => m.version < 7)
    );
    db.prepare(`INSERT INTO users (id, name) VALUES (5, 'Old user')`).run();
    db.prepare(
      'INSERT INTO events (user_id, color_id, position, timestamp) VALUES (5, 0, 0, 1)'
    ).run();
    migrate(db, migrations);

    const users = db.prepare('SELECT id, email, password_hash, role FROM users ORDER BY id').all();
    assert.deepEqual(users, [
      { id: 0, email: null, password_hash: null, role: 'user' },
      { id: 5, email: null, password_hash: null, role: 'user' },
    ]);
    assert.equal((db.pragma('foreign_key_check') as unknown[]).length, 0);
    // New accounts get ids after the old ones
    const mif = new MifDb(db);
    assert.equal(mif.registerUser('a@vu.lt', 'h', 1).user.id, 6);
    // The events table still points at users
    assert.throws(() => mif.appendEvent({ user_id: 99, color_id: 0, position: 0 }), /FOREIGN KEY/);
  });

  it('registers an account that waits for verification, a repeat replaces the password', () => {
    const { mif } = accountsDb();
    const first = mif.registerUser('jonas@vu.lt', 'hash-1', 1000);
    assert.equal(first.pending, true);
    assert.deepEqual(
      { ...first.user },
      {
        id: first.user.id,
        clerk_user_id: null,
        email: 'jonas@vu.lt',
        password_hash: 'hash-1',
        role: 'user',
        created_at: 1000,
        verified_at: null,
        banned_at: null,
        ban_reason: null,
      }
    );
    mif.addEmailToken(hash('a'), first.user.id, 'verify', 5000);

    // Same account, new password, new period; the link of the first email is dead
    const again = mif.registerUser('jonas@vu.lt', 'hash-2', 2000);
    assert.equal(again.pending, true);
    assert.equal(again.user.id, first.user.id);
    assert.equal(again.user.password_hash, 'hash-2');
    assert.equal(again.user.created_at, 2000);
    assert.equal(mif.hasEmailToken(hash('a'), 'verify', 2000), false);
    assert.equal(mif.findUserByEmail('jonas@vu.lt')?.password_hash, 'hash-2');
    assert.equal(mif.findUserByEmail('nobody@vu.lt'), undefined);
  });

  it('leaves a verified account alone when its address registers again', () => {
    const { mif } = accountsDb();
    const { user } = mif.registerUser('jonas@vu.lt', 'hash-1', 1000);
    mif.addEmailToken(hash('a'), user.id, 'verify', 5000);
    assert.equal(mif.verifyEmail(hash('a'), 1500)?.verified_at, 1500);

    const again = mif.registerUser('jonas@vu.lt', 'hash-2', 2000);
    assert.equal(again.pending, false);
    assert.equal(again.user.password_hash, 'hash-1');
    assert.equal(again.user.created_at, 1000);
  });

  it('verifies by token once, not after it expires and not with a reset token', () => {
    const { mif } = accountsDb();
    const { user } = mif.registerUser('jonas@vu.lt', 'hash-1', 1000);
    mif.addEmailToken(hash('a'), user.id, 'verify', 5000);
    mif.addEmailToken(hash('b'), user.id, 'verify', 5000);
    mif.addEmailToken(hash('c'), user.id, 'reset', 5000);

    assert.equal(mif.verifyEmail(hash('a'), 5000), undefined); // expired
    assert.equal(mif.verifyEmail(hash('c'), 2000), undefined); // wrong purpose
    assert.equal(mif.verifyEmail(hash('x'), 2000), undefined); // unknown
    assert.equal(mif.findUserByEmail('jonas@vu.lt')?.verified_at, null);

    assert.equal(mif.verifyEmail(hash('a'), 2000)?.verified_at, 2000);
    // Used up, and the other verify token went with it; the reset token stays
    assert.equal(mif.verifyEmail(hash('a'), 2100), undefined);
    assert.equal(mif.verifyEmail(hash('b'), 2100), undefined);
    assert.equal(mif.hasEmailToken(hash('c'), 'reset', 2100), true);
  });

  it('keeps sessions until they expire or are deleted', () => {
    const { mif } = accountsDb();
    const { user } = mif.registerUser('jonas@vu.lt', 'hash-1', 1000);
    mif.createSession(hash('s'), user.id, 9000, 2000);

    const found = mif.findSession(hash('s'), 3000);
    assert.equal(found?.id, user.id);
    assert.equal(found?.email, 'jonas@vu.lt');
    assert.equal(found?.session_last_seen_at, 2000);
    assert.equal(mif.findSession(hash('s'), 9000), undefined); // expired
    assert.equal(mif.findSession(hash('x'), 3000), undefined);

    mif.touchSession(hash('s'), 4000);
    assert.equal(mif.findSession(hash('s'), 4500)?.session_last_seen_at, 4000);

    assert.equal(mif.deleteSession(hash('s')), true);
    assert.equal(mif.deleteSession(hash('s')), false);
    assert.equal(mif.findSession(hash('s'), 4500), undefined);
  });

  it('a password reset uses up the token, verifies the address and closes every session', () => {
    const { mif } = accountsDb();
    const { user } = mif.registerUser('jonas@vu.lt', 'hash-1', 1000);
    mif.createSession(hash('s'), user.id, 90_000, 2000);
    mif.createSession(hash('t'), user.id, 90_000, 2000);
    mif.addEmailToken(hash('a'), user.id, 'verify', 50_000);
    mif.addEmailToken(hash('r'), user.id, 'reset', 5000);

    assert.equal(mif.resetPassword(hash('r'), 'hash-2', 5000), undefined); // expired
    assert.equal(mif.resetPassword(hash('a'), 'hash-2', 3000), undefined); // wrong purpose
    assert.equal(mif.findUserByEmail('jonas@vu.lt')?.password_hash, 'hash-1');

    const reset = mif.resetPassword(hash('r'), 'hash-2', 3000);
    assert.equal(reset?.password_hash, 'hash-2');
    assert.equal(reset?.verified_at, 3000);
    assert.equal(mif.findSession(hash('s'), 3000), undefined);
    assert.equal(mif.findSession(hash('t'), 3000), undefined);
    assert.equal(mif.resetPassword(hash('r'), 'hash-3', 3100), undefined); // used
    assert.equal(mif.hasEmailToken(hash('a'), 'verify', 3100), false);
  });

  it('a password change keeps only the session it was made from', () => {
    const { mif } = accountsDb();
    const { user } = mif.registerUser('jonas@vu.lt', 'hash-1', 1000);
    const other = mif.registerUser('ona@vu.lt', 'hash-o', 1000).user;
    mif.createSession(hash('s'), user.id, 90_000, 2000);
    mif.createSession(hash('t'), user.id, 90_000, 2000);
    mif.createSession(hash('o'), other.id, 90_000, 2000);
    mif.addEmailToken(hash('r'), user.id, 'reset', 50_000);

    mif.changePassword(user.id, 'hash-2', hash('s'));
    assert.equal(mif.findUserByEmail('jonas@vu.lt')?.password_hash, 'hash-2');
    assert.equal(mif.findSession(hash('s'), 3000)?.id, user.id);
    assert.equal(mif.findSession(hash('t'), 3000), undefined);
    assert.equal(mif.findSession(hash('o'), 3000)?.id, other.id);
    // A reset link asked for before the change does not work after it
    assert.equal(mif.hasEmailToken(hash('r'), 'reset', 3000), false);
  });

  it('removes expired sessions, expired tokens and accounts never verified', () => {
    const { mif, db } = accountsDb();
    const old = mif.registerUser('old@vu.lt', 'h', 1000).user;
    const fresh = mif.registerUser('fresh@vu.lt', 'h', 1000 + DAY).user;
    const verified = mif.registerUser('verified@vu.lt', 'h', 1000).user;
    mif.addEmailToken(hash('o'), old.id, 'verify', 1000 + DAY);
    mif.addEmailToken(hash('v'), verified.id, 'verify', 1000 + DAY);
    mif.verifyEmail(hash('v'), 2000);
    mif.addEmailToken(hash('e'), verified.id, 'reset', 3000);
    mif.addEmailToken(hash('k'), verified.id, 'reset', 9000 + DAY);
    mif.createSession(hash('s'), verified.id, 4000, 2000);
    mif.createSession(hash('t'), verified.id, 9000 + DAY, 2000);

    const now = 2000 + DAY;
    assert.deepEqual(mif.removeExpiredAuth(now, now - DAY), { sessions: 1, tokens: 2, users: 1 });
    assert.equal(mif.findUserByEmail('old@vu.lt'), undefined);
    assert.equal(mif.findUserByEmail('fresh@vu.lt')?.id, fresh.id);
    assert.equal(mif.findUserByEmail('verified@vu.lt')?.id, verified.id);
    assert.equal(mif.findSession(hash('t'), now)?.id, verified.id);
    assert.equal(mif.hasEmailToken(hash('k'), 'reset', now), true);
    // An account past its day whose link was sent again later lives until that link expires
    const late = mif.registerUser('late@vu.lt', 'h', now).user;
    mif.addEmailToken(hash('l'), late.id, 'verify', now + 2 * DAY);
    const later = now + DAY + 1000;
    assert.equal(mif.removeExpiredAuth(later, later - DAY).users, 1); // fresh@vu.lt
    assert.equal(mif.findUserByEmail('late@vu.lt')?.id, late.id);
    assert.equal(mif.verifyEmail(hash('l'), later)?.id, late.id);
    // User 0 has no email: it is not an unverified account
    assert.equal(
      (db.prepare('SELECT count(*) AS n FROM users WHERE id = 0').get() as { n: number }).n,
      1
    );
  });

  it('makes a ready account for development, and sets its password again', () => {
    const { mif } = accountsDb();
    const made = mif.ensureVerifiedUser('dev@vu.lt', 'hash-1', 1000);
    assert.equal(made.verified_at, 1000);
    assert.equal(made.password_hash, 'hash-1');

    const again = mif.ensureVerifiedUser('dev@vu.lt', 'hash-2', 2000);
    assert.equal(again.id, made.id);
    assert.equal(again.password_hash, 'hash-2');
    assert.equal(again.verified_at, 1000);
    assert.equal(again.created_at, 1000);

    // An account still waiting for its email becomes verified
    const pending = mif.registerUser('ona@vu.lt', 'hash-o', 3000).user;
    assert.equal(mif.ensureVerifiedUser('ona@vu.lt', 'hash-p', 4000).verified_at, 4000);
    assert.equal(mif.findUserByEmail('ona@vu.lt')?.id, pending.id);
  });

  it('makes exactly the verified accounts of the list administrators', () => {
    const { mif } = accountsDb();
    const admin = mif.ensureVerifiedUser('admin@vu.lt', 'h', 1000);
    mif.ensureVerifiedUser('user@vu.lt', 'h', 1000);
    // In the list, but its owner has not opened the link yet
    mif.registerUser('pending@vu.lt', 'h', 1000);
    const list = ['admin@vu.lt', 'pending@vu.lt', 'nobody@vu.lt'];

    assert.deepEqual(mif.syncAdmins(list), { promoted: 1, demoted: 0 });
    assert.equal(mif.findUserByEmail('admin@vu.lt')?.role, 'admin');
    assert.equal(mif.findUserByEmail('pending@vu.lt')?.role, 'user');
    assert.equal(mif.findUserByEmail('user@vu.lt')?.role, 'user');
    // Nothing to do the second time
    assert.deepEqual(mif.syncAdmins(list), { promoted: 0, demoted: 0 });

    // Another list: the role moves
    assert.deepEqual(mif.syncAdmins(['user@vu.lt']), { promoted: 1, demoted: 1 });
    assert.equal(mif.findUserByEmail('admin@vu.lt')?.role, 'user');
    assert.equal(mif.getAccount(admin.id, 2000)?.role, 'user');
    assert.deepEqual(mif.syncAdmins([]), { promoted: 0, demoted: 1 });
  });

  it('blocks, unblocks and signs out an account, and logs each action', () => {
    const { mif } = accountsDb();
    const admin = mif.ensureVerifiedUser('admin@vu.lt', 'h', 1000);
    const user = mif.ensureVerifiedUser('jonas@vu.lt', 'h', 1000);
    mif.createSession(hash('s'), user.id, 90_000, 2000);
    mif.createSession(hash('t'), user.id, 2500, 2000); // expired by 3000
    assert.equal(mif.getAccount(user.id, 3000)?.sessions, 1);

    const blocked = mif.blockUser(admin.id, user.id, 'spam', 3000);
    assert.equal(blocked?.banned_at, 3000);
    assert.equal(blocked?.ban_reason, 'spam');
    assert.equal(blocked?.sessions, 0);
    assert.equal(mif.findSession(hash('s'), 3000), undefined);

    const unblocked = mif.unblockUser(admin.id, user.id, 4000);
    assert.equal(unblocked?.banned_at, null);
    assert.equal(unblocked?.ban_reason, null);

    mif.createSession(hash('u'), user.id, 90_000, 4000);
    assert.equal(mif.endUserSessions(admin.id, user.id, 5000), 1);
    assert.equal(mif.endUserSessions(admin.id, user.id, 5000), 0);

    // User 0 and unknown ids are not accounts: nothing happens and nothing is logged
    for (const id of [0, 999]) {
      assert.equal(mif.blockUser(admin.id, id, 'x', 6000), undefined);
      assert.equal(mif.unblockUser(admin.id, id, 6000), undefined);
      assert.equal(mif.endUserSessions(admin.id, id, 6000), undefined);
      assert.equal(mif.getAccount(id, 6000), undefined);
    }
    assert.deepEqual(
      mif
        .getAdminLog(10)
        .map((row) => [row.action, row.target_user_id, row.details, row.timestamp]),
      [
        ['end_sessions', user.id, null, 5000],
        ['end_sessions', user.id, null, 5000],
        ['unblock', user.id, null, 4000],
        ['block', user.id, 'spam', 3000],
      ]
    );
  });

  it('keeps an unverified account an administrator blocked or acted on, when cleaning up', () => {
    const { mif } = accountsDb();
    const admin = mif.ensureVerifiedUser('admin@vu.lt', 'h', 1000);
    const blocked = mif.registerUser('blocked@vu.lt', 'h', 1000).user;
    const unblocked = mif.registerUser('unblocked@vu.lt', 'h', 1000).user;
    const untouched = mif.registerUser('untouched@vu.lt', 'h', 1000).user;
    mif.blockUser(admin.id, blocked.id, 'spam', 2000);
    mif.blockUser(admin.id, unblocked.id, 'by mistake', 2000);
    mif.unblockUser(admin.id, unblocked.id, 2100);

    // A day later: without the rule this delete breaks a foreign key of admin_log, and the
    // block would be gone with the row
    const later = 1000 + DAY + 1;
    assert.deepEqual(mif.removeExpiredAuth(later, later - DAY), {
      sessions: 0,
      tokens: 0,
      users: 1,
    });
    assert.equal(mif.findUserByEmail('untouched@vu.lt'), undefined);
    assert.equal(mif.findUserByEmail('blocked@vu.lt')?.banned_at, 2000);
    assert.equal(mif.findUserByEmail('unblocked@vu.lt')?.id, unblocked.id);
    assert.equal(untouched.id > 0, true);
    assert.equal(mif.getAdminLog(10).length, 3);
    // The blocked address cannot come back by registering again
    assert.equal(mif.registerUser('blocked@vu.lt', 'h2', later).user.banned_at, 2000);
  });

  it('finds accounts by a part of the address, wildcards taken literally', () => {
    const { mif } = accountsDb();
    for (const email of ['jonas@vu.lt', 'jonas_2@vu.lt', 'ona@mif.vu.lt']) {
      mif.ensureVerifiedUser(email, 'h', 1000);
    }
    const emails = (text: string, limit = 20) =>
      mif.searchUsers(text, limit, 2000).map((user) => user.email);
    assert.deepEqual(emails('jonas'), ['jonas@vu.lt', 'jonas_2@vu.lt']);
    assert.deepEqual(emails('vu.lt', 2), ['jonas@vu.lt', 'jonas_2@vu.lt']);
    assert.deepEqual(emails('s_2'), ['jonas_2@vu.lt']);
    assert.deepEqual(emails('%'), []);
    assert.deepEqual(emails('\\'), []);
    assert.deepEqual(emails('gmail'), []);
  });

  it('finds an account by its user id too, first, but never a system user', () => {
    const { mif } = accountsDb();
    const ona = mif.ensureVerifiedUser('ona@vu.lt', 'h', 1000);
    mif.ensureVerifiedUser(`user${ona.id}@vu.lt`, 'h', 1000);
    const emails = (text: string) => mif.searchUsers(text, 20, 2000).map((user) => user.email);
    // The id of a restore's changedBy, and the same digits in an address after it
    assert.deepEqual(emails(String(ona.id)), ['ona@vu.lt', `user${ona.id}@vu.lt`]);
    assert.deepEqual(emails(' 0 '), []);
  });

  it('deletes an account but keeps its row, its pixels and the admin log', () => {
    const { mif, db } = accountsDb();
    const admin = mif.ensureVerifiedUser('admin@vu.lt', 'h', 1000);
    const user = mif.ensureVerifiedUser('jonas@vu.lt', 'h', 1000);
    mif.createSession(hash('s'), user.id, 90_000, 2000);
    mif.addEmailToken(hash('r'), user.id, 'reset', 90_000);
    mif.addToWaitlist('jonas@vu.lt', 'w'.repeat(43), 2000);
    mif.appendEvent({ user_id: user.id, color_id: 0, position: 3 }, 2000);
    mif.blockUser(admin.id, user.id, 'spam', 2500);
    mif.unblockUser(admin.id, user.id, 2600);

    assert.equal(mif.deleteAccount(user.id), true);
    assert.equal(mif.findUserByEmail('jonas@vu.lt'), undefined);
    assert.equal(mif.getAccount(user.id, 3000), undefined);
    assert.equal(mif.hasEmailToken(hash('r'), 'reset', 3000), false);
    const count = (table: string) =>
      (db.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n;
    assert.equal(count('sessions'), 0);
    assert.equal(count('waitlist'), 0);
    assert.equal(count('events'), 1);
    assert.equal(count('admin_log'), 2);
    assert.equal((db.pragma('foreign_key_check') as unknown[]).length, 0);

    // Twice, user 0 and an unknown id: nothing to delete
    assert.equal(mif.deleteAccount(user.id), false);
    assert.equal(mif.deleteAccount(0), false);
    assert.equal(mif.deleteAccount(999), false);
    // The address is free again
    assert.notEqual(mif.registerUser('jonas@vu.lt', 'h2', 4000).user.id, user.id);
  });

  it('rejects an account without a password, an upper-case address and an unknown role', () => {
    const { db } = accountsDb();
    const insert = (columns: string, values: string) =>
      db.prepare(`INSERT INTO users (${columns}, created_at) VALUES (${values}, 1)`).run();
    assert.throws(() => insert('email', `'a@vu.lt'`), /CHECK constraint/);
    assert.throws(() => insert('password_hash', `'h'`), /CHECK constraint/);
    assert.throws(() => insert('email, password_hash', `'A@vu.lt', 'h'`), /CHECK constraint/);
    assert.throws(() => insert('email, password_hash, role', `'a@vu.lt', 'h', 'root'`), /CHECK/);
    insert('email, password_hash, role', `'a@vu.lt', 'h', 'admin'`);
    assert.throws(() => insert('email, password_hash', `'a@vu.lt', 'h'`), /UNIQUE constraint/);
  });

  it('provisions and links Clerk accounts by clerk_user_id and email', () => {
    const { mif } = accountsDb();
    // Brand-new Clerk user without a local password hash
    const created = mif.upsertClerkUser('user_clerk_1', 'Jonas@MIF.stud.vu.lt', 1000);
    assert.equal(created.clerk_user_id, 'user_clerk_1');
    assert.equal(created.email, 'jonas@mif.stud.vu.lt');
    assert.equal(created.password_hash, null);
    assert.equal(created.verified_at, 1000);
    assert.equal(mif.findUserByClerkId('user_clerk_1')?.id, created.id);

    // Email update on the same Clerk user preserves the local integer id
    const renamed = mif.upsertClerkUser('user_clerk_1', 'jonas.new@mif.stud.vu.lt', 2000);
    assert.equal(renamed.id, created.id);
    assert.equal(renamed.email, 'jonas.new@mif.stud.vu.lt');

    // Linking an existing legacy user by email preserves its id and attaches clerk_user_id
    const legacy = mif.ensureVerifiedUser('ona@vu.lt', 'legacy-hash', 1500);
    const linked = mif.upsertClerkUser('user_clerk_2', 'ona@vu.lt', 3000);
    assert.equal(linked.id, legacy.id);
    assert.equal(linked.clerk_user_id, 'user_clerk_2');
  });
});

describe('MifDb cooldown', () => {
  function cooldownDb(): { mif: MifDb; db: Database.Database } {
    const db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    migrate(db, loadMigrations(MIGRATIONS_DIR));
    return { mif: new MifDb(db), db };
  }
  const pixel = (user_id: number, position = 0) => ({ user_id, color_id: 0, position });

  it('rejects a pixel within the cooldown of the same user and writes nothing', () => {
    const { mif } = cooldownDb();
    const jonas = mif.ensureVerifiedUser('jonas@vu.lt', 'h', 1000).id;
    const ona = mif.ensureVerifiedUser('ona@vu.lt', 'h', 1000).id;

    const first = mif.appendEvent(pixel(jonas), 10_000, { cooldownMs: 60_000 });
    assert.equal(mif.getLastPlacementAt(jonas), 10_000);
    assert.throws(
      () => mif.appendEvent(pixel(jonas, 1), 69_999, { cooldownMs: 60_000 }),
      (error: unknown) => error instanceof CooldownError && error.nextPlacementAt === 70_000
    );
    assert.equal(mif.getLastEventId(), first);
    // Someone else is not held back by it
    mif.appendEvent(pixel(ona), 20_000, { cooldownMs: 60_000 });
    // Exactly the cooldown later is fine
    assert.equal(mif.appendEvent(pixel(jonas, 2), 70_000, { cooldownMs: 60_000 }), first + 2);
    assert.equal(mif.getLastPlacementAt(jonas), 70_000);
  });

  it('places without a check when the cooldown is 0', () => {
    const { mif } = cooldownDb();
    mif.appendEvent(pixel(0), 1000, { cooldownMs: 60_000 });
    mif.appendEvent(pixel(0), 1001);
    mif.appendEvent(pixel(0), 1002, { cooldownMs: 0 });
    assert.equal(mif.getLastEventId(), 3);
    assert.equal(mif.getLastPlacementAt(0), 1002);
    assert.equal(mif.getLastPlacementAt(99), undefined);
  });

  it('measures from the newest event, even when the clock went back', () => {
    const { mif } = cooldownDb();
    mif.appendEvent(pixel(0), 50_000);
    mif.appendEvent(pixel(0), 40_000);
    assert.equal(mif.getLastPlacementAt(0), 40_000);
    assert.throws(() => mif.appendEvent(pixel(0), 45_000, { cooldownMs: 10_000 }), CooldownError);
    mif.appendEvent(pixel(0), 50_000, { cooldownMs: 10_000 });
  });

  it('finds the last pixel of a user through the index', () => {
    const { db } = cooldownDb();
    const plan = db
      .prepare(
        'EXPLAIN QUERY PLAN SELECT timestamp FROM events WHERE user_id = ? ORDER BY id DESC LIMIT 1'
      )
      .all(1) as { detail: string }[];
    assert.match(plan.map((row) => row.detail).join(' '), /USING INDEX events_user_id/);
  });

  it('stores the cooldown an administrator sets and logs every change', () => {
    const { mif, db } = cooldownDb();
    const admin = mif.ensureVerifiedUser('admin@vu.lt', 'h', 1000);
    assert.equal(mif.getPixelCooldownMs(), null);

    mif.setPixelCooldownMs(admin.id, 30_000, 2000);
    assert.equal(mif.getPixelCooldownMs(), 30_000);
    mif.setPixelCooldownMs(admin.id, 0, 3000);
    assert.equal(mif.getPixelCooldownMs(), 0);
    mif.setPixelCooldownMs(admin.id, null, 4000);
    assert.equal(mif.getPixelCooldownMs(), null);

    assert.deepEqual(
      mif
        .getAdminLog(10)
        .map((row) => [row.admin_id, row.action, row.target_user_id, row.details, row.timestamp]),
      [
        [admin.id, 'set_cooldown', null, null, 4000],
        [admin.id, 'set_cooldown', null, '0', 3000],
        [admin.id, 'set_cooldown', null, '30000', 2000],
      ]
    );
    assert.throws(() => mif.setPixelCooldownMs(admin.id, -1, 5000), /CHECK constraint/);
    // Account actions still need an account, a setting has none
    const log = (action: string, target: number | null) =>
      db
        .prepare(
          'INSERT INTO admin_log (admin_id, action, target_user_id, timestamp) VALUES (?, ?, ?, 1)'
        )
        .run(admin.id, action, target);
    assert.throws(() => log('block', null), /CHECK constraint/);
    assert.throws(() => log('set_cooldown', admin.id), /CHECK constraint/);
  });

  it('migration 009 keeps the admin log', () => {
    const db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    const migrations = loadMigrations(MIGRATIONS_DIR);
    migrate(
      db,
      migrations.filter((m) => m.version < 9)
    );
    // MifDb needs the new schema, so the rows of version 8 are written by hand
    const account = db.prepare(
      'INSERT INTO users (email, password_hash, created_at) VALUES (?, ?, 1000) RETURNING id'
    );
    const admin = account.get('admin@vu.lt', 'h') as { id: number };
    const user = account.get('jonas@vu.lt', 'h') as { id: number };
    db.prepare(
      `INSERT INTO admin_log (admin_id, action, target_user_id, details, timestamp)
         VALUES (?, 'block', ?, 'spam', 2000)`
    ).run(admin.id, user.id);
    migrate(db, migrations);

    assert.deepEqual(
      db.prepare('SELECT id, admin_id, action, target_user_id, details FROM admin_log').all(),
      [{ id: 1, admin_id: admin.id, action: 'block', target_user_id: user.id, details: 'spam' }]
    );
    assert.equal((db.pragma('foreign_key_check') as unknown[]).length, 0);
    // The ids go on after the old rows
    const mif = new MifDb(db);
    mif.setPixelCooldownMs(admin.id, 1000, 3000);
    assert.equal(mif.getAdminLog(1)[0]?.id, 2);
  });
});

describe('MifDb request id (MP-71)', () => {
  function requestDb(file = ':memory:'): { mif: MifDb; db: Database.Database } {
    const db = new Database(file);
    db.pragma('foreign_keys = ON');
    migrate(db, loadMigrations(MIGRATIONS_DIR));
    return { mif: new MifDb(db), db };
  }
  const ID = '3b241101-e2bb-4255-8caf-4136c566a962';
  const pixel = (user_id: number, request_id?: string | null, position = 4, color_id = 2) => ({
    user_id,
    color_id,
    position,
    request_id,
  });

  it('answers a repeated id with the first event, without a cooldown check or a second row', () => {
    const { mif } = requestDb();
    const jonas = mif.ensureVerifiedUser('jonas@vu.lt', 'h', 1000).id;

    const first = mif.appendEventOnce(pixel(jonas, ID), 10_000, { cooldownMs: 60_000 });
    assert.deepEqual(first, { id: first.id, timestamp: 10_000, repeated: false });
    // Within the cooldown: the repeat is the same pixel, not a new one
    assert.deepEqual(mif.appendEventOnce(pixel(jonas, ID), 12_000, { cooldownMs: 60_000 }), {
      id: first.id,
      timestamp: 10_000,
      repeated: true,
    });
    assert.equal(mif.appendEvent(pixel(jonas, ID), 13_000, { cooldownMs: 60_000 }), first.id);
    assert.equal(mif.getLastEventId(), first.id);
    assert.equal(mif.getLastPlacementAt(jonas), 10_000);
    // A new id is a new pixel, and the cooldown applies to it
    assert.throws(
      () => mif.appendEventOnce(pixel(jonas, 'another-id-0000001'), 14_000, { cooldownMs: 60_000 }),
      CooldownError
    );
  });

  it('refuses an id reused for another position or color and writes nothing', () => {
    const { mif } = requestDb();
    const first = mif.appendEvent(pixel(0, ID), 1000);
    for (const other of [pixel(0, ID, 5), pixel(0, ID, 4, 3)]) {
      assert.throws(
        () => mif.appendEventOnce(other, 2000),
        (error: unknown) => error instanceof RequestIdReusedError && error.eventId === first
      );
    }
    assert.equal(mif.getLastEventId(), first);
  });

  it('keeps ids apart per user and leaves events without an id alone', () => {
    const { mif } = requestDb();
    const ona = mif.ensureVerifiedUser('ona@vu.lt', 'h', 1000).id;
    const a = mif.appendEvent(pixel(0, ID), 1000);
    const b = mif.appendEventOnce(pixel(ona, ID), 1000);
    assert.equal(b.repeated, false);
    assert.notEqual(a, b.id);
    // Without an id every request is a new pixel, as before
    const c = mif.appendEventOnce(pixel(0), 2000);
    const d = mif.appendEventOnce(pixel(0, null), 2000);
    assert.equal(c.repeated || d.repeated, false);
    assert.equal(d.id, c.id + 1);
    // The id is not part of what the rest of the code reads
    assert.deepEqual(Object.keys(mif.getEventsAfter(0)[0]!).sort(), [
      'color_id',
      'id',
      'position',
      'timestamp',
      'user_id',
    ]);
  });

  it('lets the database refuse a second event with the same id', () => {
    const { db } = requestDb();
    const insert = db.prepare(
      'INSERT INTO events (user_id, color_id, position, timestamp, request_id) VALUES (0, 0, 0, 1, ?)'
    );
    insert.run(ID);
    assert.throws(() => insert.run(ID), /UNIQUE constraint/);
    insert.run(null);
    insert.run(null);
    assert.throws(() => insert.run(''), /CHECK constraint/);
    assert.throws(() => insert.run('x'.repeat(65)), /CHECK constraint/);
    const plan = db
      .prepare('EXPLAIN QUERY PLAN SELECT id FROM events WHERE user_id = ? AND request_id = ?')
      .all(0, ID) as { detail: string }[];
    assert.match(plan.map((row) => row.detail).join(' '), /events_user_request_id/);
  });

  it('recognises a repeat after a restart', () => {
    const dir = tmpDir();
    const file = path.join(dir, 't.db');
    const before = requestDb(file);
    const first = before.mif.appendEvent(pixel(0, ID), 1000);
    before.db.close();

    const after = requestDb(file);
    assert.deepEqual(after.mif.appendEventOnce(pixel(0, ID), 2000, { cooldownMs: 60_000 }), {
      id: first,
      timestamp: 1000,
      repeated: true,
    });
    after.db.close();
    fs.rmSync(dir, { recursive: true });
  });
});

describe('MifDb locked areas and restore (MP-153)', () => {
  // A 128 x 128 canvas (migration 002): position = y * 128 + x
  const W = 128;
  const at = (x: number, y: number) => y * W + x;
  function canvasDb(file = ':memory:'): { mif: MifDb; db: Database.Database; admin: number } {
    const db = new Database(file);
    db.pragma('foreign_keys = ON');
    migrate(db, loadMigrations(MIGRATIONS_DIR));
    const mif = new MifDb(db);
    return { mif, db, admin: mif.ensureVerifiedUser('admin@vu.lt', 'h', 1).id };
  }
  const pixel = (user_id: number, x: number, y: number, color_id = 2) => ({
    user_id,
    color_id,
    position: at(x, y),
  });
  // The colour of every cell of an area by its newest event, row by row; null: never painted
  const colors = (db: Database.Database, x0: number, y0: number, x1: number, y1: number) => {
    const newest = db.prepare(
      'SELECT color_id FROM events WHERE position = ? ORDER BY id DESC LIMIT 1'
    );
    const rows: (number | null)[][] = [];
    for (let y = y0; y <= y1; y += 1) {
      const row: (number | null)[] = [];
      for (let x = x0; x <= x1; x += 1) {
        row.push((newest.get(at(x, y)) as { color_id: number } | undefined)?.color_id ?? null);
      }
      rows.push(row);
    }
    return rows;
  };

  it('refuses a pixel inside an active lock unless locks are ignored, and writes nothing', () => {
    const { mif, admin } = canvasDb();
    const lock = mif.lockArea(admin, { x0: 10, y0: 20, x1: 12, y1: 21 }, 1000).lock;
    assert.equal(lock.removed_at, null);

    // Every corner of the area is inside, the cells next to it are not
    for (const [x, y] of [
      [10, 20],
      [12, 20],
      [10, 21],
      [12, 21],
    ]) {
      assert.throws(
        () => mif.appendEvent(pixel(0, x, y), 2000),
        (error: unknown) => error instanceof LockedError && error.lock.id === lock.id
      );
    }
    assert.equal(mif.getLastEventId(), 0);
    for (const [x, y] of [
      [9, 20],
      [13, 20],
      [10, 19],
      [10, 22],
    ]) {
      mif.appendEvent(pixel(0, x, y), 2000);
    }
    assert.equal(mif.getLastEventId(), 4);
    // An administrator places there
    mif.appendEvent(pixel(admin, 11, 20), 2000, { ignoreLocks: true });
    assert.equal(mif.getLastEventId(), 5);
  });

  it('works on the cell, not the position: a lock does not wrap into the next row', () => {
    const { mif, admin } = canvasDb();
    mif.lockArea(admin, { x0: 126, y0: 5, x1: 127, y1: 5 }, 1000);
    // (0, 6) is the position right after (127, 5)
    mif.appendEvent(pixel(0, 0, 6), 2000);
    assert.throws(() => mif.appendEvent(pixel(0, 127, 5), 2000), LockedError);
  });

  it('checks the lock before the cooldown, and a repeat of a pixel placed before the lock', () => {
    const { mif, admin } = canvasDb();
    const jonas = mif.ensureVerifiedUser('jonas@vu.lt', 'h', 1).id;
    const first = mif.appendEventOnce({ ...pixel(jonas, 3, 3), request_id: 'req-1' }, 1000, {
      cooldownMs: 60_000,
    });
    mif.lockArea(admin, { x0: 0, y0: 0, x1: 7, y1: 7 }, 1500);
    // The retry of the request placed before the lock gets its pixel back
    assert.deepEqual(
      mif.appendEventOnce({ ...pixel(jonas, 3, 3), request_id: 'req-1' }, 2000, {
        cooldownMs: 60_000,
      }),
      { ...first, repeated: true }
    );
    // A new pixel there is refused for the lock, not the cooldown
    assert.throws(
      () => mif.appendEvent(pixel(jonas, 4, 4), 2000, { cooldownMs: 60_000 }),
      LockedError
    );
  });

  it('unlocks once, keeps the row and logs every lock and unlock', () => {
    const { mif, db, admin } = canvasDb();
    const area = { x0: 0, y0: 0, x1: 1, y1: 1 };
    const a = mif.lockArea(admin, area, 1000).lock;
    const b = mif.lockArea(admin, { x0: 5, y0: 5, x1: 5, y1: 5 }, 1100).lock;
    assert.deepEqual(
      mif.getActiveLocks().map((lock) => lock.id),
      [a.id, b.id]
    );
    const lifted = mif.unlockArea(admin, a.id, 2000);
    assert.equal(lifted?.removed_at, 2000);
    assert.equal(lifted?.removed_by, admin);
    assert.equal(mif.unlockArea(admin, a.id, 3000), undefined);
    assert.equal(mif.unlockArea(admin, 999, 3000), undefined);
    assert.deepEqual(
      mif.getActiveLocks().map((lock) => lock.id),
      [b.id]
    );
    mif.appendEvent(pixel(0, 0, 0), 4000);
    assert.equal(
      (db.prepare('SELECT count(*) AS n FROM canvas_locks').get() as { n: number }).n,
      2
    );
    assert.deepEqual(
      mif
        .getAdminLog(10)
        .reverse()
        .map((row) => [row.action, row.target_user_id, JSON.parse(row.details!), row.timestamp]),
      [
        ['lock', null, { lockId: a.id, area }, 1000],
        ['lock', null, { lockId: b.id, area: { x0: 5, y0: 5, x1: 5, y1: 5 } }, 1100],
        ['unlock', null, { lockId: a.id, area }, 2000],
      ]
    );
    // The database refuses corners in the wrong order
    assert.throws(() => mif.lockArea(admin, { x0: 2, y0: 0, x1: 1, y1: 0 }, 1), /CHECK/);
  });

  it('answers the lock in force when the same area is locked again', () => {
    const { mif, admin } = canvasDb();
    const area = { x0: 1, y0: 1, x1: 2, y1: 2 };
    const first = mif.lockArea(admin, area, 1000);
    assert.equal(first.created, true);
    assert.deepEqual(mif.lockArea(admin, area, 2000), { lock: first.lock, created: false });
    // Another area, even an overlapping one, is a lock of its own
    assert.equal(mif.lockArea(admin, { ...area, x1: 3 }, 2000).created, true);
    assert.equal(mif.getActiveLocks().length, 2);
    assert.equal(mif.getAdminLog(10).length, 2);
    // Once lifted, the area can be locked again
    mif.unlockArea(admin, first.lock.id, 3000);
    assert.equal(mif.lockArea(admin, area, 4000).created, true);
  });

  it('keeps the locks over a restart', () => {
    const file = path.join(tmpDir(), 'locks.db');
    const before = canvasDb(file);
    before.mif.lockArea(before.admin, { x0: 0, y0: 0, x1: 3, y1: 3 }, 1000);
    before.db.close();
    const db = new Database(file);
    db.pragma('foreign_keys = ON');
    const mif = new MifDb(db);
    assert.throws(() => mif.appendEvent(pixel(0, 2, 2), 2000), LockedError);
    db.close();
  });

  it('restores an area to a past event: a picture worked out by hand comes back', () => {
    const { mif, db, admin } = canvasDb();
    const vandal = mif.ensureVerifiedUser('vandal@vu.lt', 'h', 1).id;
    // The picture in (0,0)..(2,1): row 0 = 1 2 3, row 1 = 4 5 (never painted)
    mif.appendEvent(pixel(0, 0, 0, 1), 1000);
    mif.appendEvent(pixel(0, 1, 0, 2), 1001);
    mif.appendEvent(pixel(0, 2, 0, 3), 1002);
    mif.appendEvent(pixel(0, 0, 1, 4), 1003);
    const picture = mif.appendEvent(pixel(0, 1, 1, 5), 1004);
    // The vandalism: three cells inside, one outside the area
    mif.appendEvent(pixel(vandal, 0, 0, 7), 2000);
    mif.appendEvent(pixel(vandal, 1, 1, 7), 2001);
    mif.appendEvent(pixel(vandal, 2, 1, 7), 2002);
    mif.appendEvent(pixel(vandal, 3, 0, 7), 2003);
    const before = mif.getLastEventId();

    const restored = mif.restoreArea(
      admin,
      { x0: 0, y0: 0, x1: 2, y1: 1 },
      { eventId: picture },
      {},
      3000
    );

    assert.equal(restored.toEventId, picture);
    assert.equal(restored.blankCells, 1);
    // Only the two changed cells that had a colour then; (2,1) was blank then, so it stays
    assert.deepEqual(
      restored.events.map((e) => [e.id, e.position, e.color_id, e.user_id, e.timestamp]),
      [
        [before + 1, at(0, 0), 1, admin, 3000],
        [before + 2, at(1, 1), 5, admin, 3000],
      ]
    );
    assert.deepEqual(colors(db, 0, 0, 3, 1), [
      [1, 2, 3, 7],
      [4, 5, 7, null],
    ]);
    // Nothing is deleted: the history of a restored cell has the picture, the vandal, the restore
    assert.deepEqual(
      mif.getPixelHistory(at(0, 0), 10).map((e) => [e.user_id, e.color_id]),
      [
        [admin, 1],
        [vandal, 7],
        [0, 1],
      ]
    );
    const log = mif.getAdminLog(1)[0];
    assert.equal(log.id, restored.logId);
    assert.deepEqual(
      [log.action, log.target_user_id, JSON.parse(log.details!)],
      [
        'restore',
        null,
        {
          area: { x0: 0, y0: 0, x1: 2, y1: 1 },
          toEventId: picture,
          blankColorId: null,
          blankCells: 1,
          written: 2,
          firstEventId: before + 1,
          lastEventId: before + 2,
        },
      ]
    );
  });

  it('paints the cells painted on an empty canvas with blankColorId, and only those', () => {
    const { mif, db, admin } = canvasDb();
    mif.appendEvent(pixel(0, 0, 0, 3), 1000);
    mif.appendEvent(pixel(0, 1, 0, 6), 2000);
    const area = { x0: 0, y0: 0, x1: 2, y1: 0 };
    // Without a blank colour the two cells stay, and the answer counts them
    const kept = mif.restoreArea(admin, area, { eventId: 0 }, {}, 3000);
    assert.deepEqual([kept.changes, kept.blankCells, kept.events.length], [0, 2, 0]);
    const restored = mif.restoreArea(admin, area, { eventId: 0 }, { blankColorId: 1 }, 3000);
    assert.deepEqual([restored.toEventId, restored.toEventAt], [0, null]);
    // Who painted since is the dry run's answer; the real restore does not read it
    assert.equal(restored.changedBy, null);
    assert.equal(restored.blankCells, 2);
    // (2,0) was never painted and still is not: it already looks as it did, nothing is written
    assert.deepEqual(colors(db, 0, 0, 2, 0), [[1, 1, null]]);
    assert.equal(restored.events.length, 2);
  });

  it('answers who painted the area after the moment, most pixels first', () => {
    const { mif, admin } = canvasDb();
    const jonas = mif.ensureVerifiedUser('jonas@vu.lt', 'h', 1).id;
    const ona = mif.ensureVerifiedUser('ona@vu.lt', 'h', 1).id;
    mif.appendEvent(pixel(ona, 0, 0, 3), 1000);
    mif.appendEvent(pixel(jonas, 0, 0, 4), 2000);
    mif.appendEvent(pixel(jonas, 1, 1, 4), 3000);
    mif.appendEvent(pixel(ona, 5, 5, 4), 3500); // outside the area
    mif.appendEvent(pixel(ona, 1, 0, 5), 4000);
    mif.appendEvent(pixel(jonas, 0, 1, 4), 5000);
    const dry = mif.restoreArea(
      admin,
      { x0: 0, y0: 0, x1: 1, y1: 1 },
      { at: 1500 },
      { dryRun: true },
      6000
    );
    assert.deepEqual([dry.toEventId, dry.toEventAt], [1, 1000]);
    assert.deepEqual(dry.changedBy, [
      { userId: jonas, pixels: 3, firstEventId: 2, firstAt: 2000, lastAt: 5000 },
      { userId: ona, pixels: 1, firstEventId: 5, firstAt: 4000, lastAt: 4000 },
    ]);
  });

  it('finds the moment by time: the newest event placed at or before it', () => {
    const { mif, db, admin } = canvasDb();
    mif.appendEvent(pixel(0, 0, 0, 1), 1000);
    mif.appendEvent(pixel(0, 0, 0, 2), 2000);
    mif.appendEvent(pixel(0, 0, 0, 3), 3000);
    const cell = { x0: 0, y0: 0, x1: 0, y1: 0 };
    assert.equal(mif.restoreArea(admin, cell, { at: 2500 }, {}, 4000).toEventId, 2);
    assert.deepEqual(colors(db, 0, 0, 0, 0), [[2]]);
    // The first event's own time is in the log; the empty canvas is eventId 0, not a time
    assert.equal(mif.restoreArea(admin, cell, { at: 1000 }, {}, 4000).toEventId, 1);
  });

  it('refuses a time before the first event or after now: seconds for milliseconds', () => {
    const { mif, admin } = canvasDb();
    const cell = { x0: 0, y0: 0, x1: 0, y1: 0 };
    // No events at all
    assert.throws(
      () => mif.restoreArea(admin, cell, { at: 5 }, {}, 4000),
      (error: unknown) => error instanceof MomentOutOfRangeError && error.firstAt === null
    );
    mif.appendEvent(pixel(0, 0, 0, 1), 1_760_000_000_000);
    const now = 1_760_000_100_000;
    for (const at of [1_760_000_050, 1_759_999_999_999, now + 1]) {
      assert.throws(
        () => mif.restoreArea(admin, cell, { at }, { blankColorId: 0 }, now),
        (error: unknown) =>
          error instanceof MomentOutOfRangeError &&
          error.at === at &&
          error.firstAt === 1_760_000_000_000 &&
          error.now === now,
        String(at)
      );
    }
    assert.deepEqual([mif.getLastEventId(), mif.getAdminLog(10).length], [1, 0]);
    assert.equal(mif.restoreArea(admin, cell, { at: now }, {}, now).toEventId, 1);
  });

  it('answers a dry run with what would change and writes nothing, not even the admin log', () => {
    const { mif, db, admin } = canvasDb();
    mif.appendEvent(pixel(0, 0, 0, 1), 1000);
    mif.appendEvent(pixel(0, 0, 0, 7), 2000);
    mif.appendEvent(pixel(0, 1, 0, 7), 2000);
    const area = { x0: 0, y0: 0, x1: 2, y1: 0 };
    const dry = mif.restoreArea(admin, area, { eventId: 1 }, { blankColorId: 1, dryRun: true });
    assert.deepEqual(dry, {
      toEventId: 1,
      toEventAt: 1000,
      changedBy: [{ userId: 0, pixels: 2, firstEventId: 2, firstAt: 2000, lastAt: 2000 }],
      events: [],
      changes: 2,
      blankCells: 1,
      logId: null,
    });
    assert.deepEqual([mif.getLastEventId(), mif.getAdminLog(10).length], [3, 0]);
    assert.deepEqual(colors(db, 0, 0, 2, 0), [[7, 7, null]]);
    // The real one changes exactly what the dry run said
    const real = mif.restoreArea(admin, area, { eventId: 1 }, { blankColorId: 1 });
    assert.equal(real.changes, 2);
    assert.deepEqual(colors(db, 0, 0, 2, 0), [[1, 1, null]]);
    // And a restore to the event before it undoes all of it, the blank colour too: that colour
    // only went on cells that had one
    mif.restoreArea(admin, area, { eventId: real.events[0]!.id - 1 });
    assert.deepEqual(colors(db, 0, 0, 2, 0), [[7, 7, null]]);
  });

  it('writes nothing for an area that did not change, and still logs the restore', () => {
    const { mif, admin } = canvasDb();
    mif.appendEvent(pixel(0, 0, 0, 1), 1000);
    mif.appendEvent(pixel(0, 50, 50, 2), 2000);
    const restored = mif.restoreArea(admin, { x0: 0, y0: 0, x1: 9, y1: 9 }, { eventId: 1 });
    assert.deepEqual([restored.events.length, mif.getLastEventId()], [0, 2]);
    const details = JSON.parse(mif.getAdminLog(1)[0].details!);
    assert.equal(details.written, 0);
    assert.equal(details.firstEventId, undefined);
  });

  it('refuses a moment after the last event and an area off the canvas, writing nothing', () => {
    const { mif, admin } = canvasDb();
    mif.appendEvent(pixel(0, 0, 0, 1), 1000);
    assert.throws(
      () => mif.restoreArea(admin, { x0: 0, y0: 0, x1: 0, y1: 0 }, { eventId: 2 }),
      (error: unknown) =>
        error instanceof UnknownEventError && error.eventId === 2 && error.lastEventId === 1
    );
    for (const area of [
      { x0: 120, y0: 0, x1: 128, y1: 0 },
      { x0: 3, y0: 0, x1: 2, y1: 0 },
      { x0: 0, y0: 2, x1: 0, y1: 1 },
      { x0: -1, y0: 0, x1: 0, y1: 0 },
    ]) {
      assert.throws(
        () => mif.restoreArea(admin, area, { eventId: 0 }, { blankColorId: 1 }),
        RangeError,
        JSON.stringify(area)
      );
    }
    assert.throws(
      () => mif.restoreArea(admin, { x0: 0, y0: 0, x1: 0, y1: 0 }, { eventId: -1 }),
      RangeError
    );
    assert.deepEqual([mif.getLastEventId(), mif.getAdminLog(10).length], [1, 0]);
  });

  it('places a restore inside a locked area: it is an administrator acting', () => {
    const { mif, db, admin } = canvasDb();
    mif.appendEvent(pixel(0, 0, 0, 1), 1000);
    mif.appendEvent(pixel(0, 0, 0, 7), 2000);
    mif.lockArea(admin, { x0: 0, y0: 0, x1: 0, y1: 0 }, 2500);
    mif.restoreArea(admin, { x0: 0, y0: 0, x1: 0, y1: 0 }, { eventId: 1 });
    assert.deepEqual(colors(db, 0, 0, 0, 0), [[1]]);
  });

  it('reads the past colour of a cell through the index', () => {
    const { db } = canvasDb();
    const plan = db
      .prepare(
        'EXPLAIN QUERY PLAN SELECT color_id FROM events WHERE position = ? AND id <= ? ORDER BY id DESC LIMIT 1'
      )
      .all(1, 1) as { detail: string }[];
    assert.match(
      plan.map((row) => row.detail).join(' '),
      /USING (COVERING )?INDEX events_position/
    );
  });

  it('migration 011 keeps the admin log', () => {
    const db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    const migrations = loadMigrations(MIGRATIONS_DIR);
    migrate(
      db,
      migrations.filter((m) => m.version < 11)
    );
    const admin = (
      db
        .prepare(
          `INSERT INTO users (email, password_hash, created_at) VALUES ('admin@vu.lt', 'h', 1)
           RETURNING id`
        )
        .get() as { id: number }
    ).id;
    db.prepare(
      `INSERT INTO admin_log (admin_id, action, target_user_id, details, timestamp)
         VALUES (?, 'set_cooldown', NULL, '5000', 2000)`
    ).run(admin);
    migrate(db, migrations);
    assert.deepEqual(db.prepare('SELECT id, action, details FROM admin_log').all(), [
      { id: 1, action: 'set_cooldown', details: '5000' },
    ]);
    const mif = new MifDb(db);
    mif.lockArea(admin, { x0: 0, y0: 0, x1: 0, y1: 0 }, 3000);
    assert.equal(mif.getAdminLog(1)[0]?.id, 2);
    // A canvas action has no account; an account action still needs one
    const log = (action: string, target: number | null) =>
      db
        .prepare(
          'INSERT INTO admin_log (admin_id, action, target_user_id, timestamp) VALUES (?, ?, ?, 1)'
        )
        .run(admin, action, target);
    assert.throws(() => log('restore', admin), /CHECK constraint/);
    assert.throws(() => log('unblock', null), /CHECK constraint/);
    assert.throws(() => log('repaint', null), /CHECK constraint/);
  });
});
