import Database from 'better-sqlite3';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { CanvasArea, CanvasSize, PaletteColor, UserRole } from '@mifplace/shared';
import { resolveFromRoot } from './env.js';

export type Db = Database.Database;

// An account has an email (and optionally a Clerk user id and/or legacy password hash);
// a system user (user 0 of the seed scripts) has none and cannot sign in.
export interface UserRow {
  id: number;
  clerk_user_id: string | null;
  email: string | null;
  password_hash: string | null;
  role: UserRole;
  created_at: number;
  verified_at: number | null;
  banned_at: number | null;
  ban_reason: string | null;
}

// The user of a session, with the time the session was last seen
export type SessionUserRow = UserRow & { session_last_seen_at: number };

// An account as an administrator sees it: with the number of its sessions that have not expired
export type AdminUserRow = UserRow & { sessions: number };

export type AdminAction =
  'block' | 'unblock' | 'end_sessions' | 'set_cooldown' | 'restore' | 'lock' | 'unlock';

export interface AdminLogRow {
  id: number;
  admin_id: number;
  action: AdminAction;
  // The account acted on; null for a setting (set_cooldown) and for the canvas (restore, lock,
  // unlock)
  target_user_id: number | null;
  // The reason of a block; the new cooldown in milliseconds (null: back to the default); JSON
  // for restore, lock and unlock (see restoreArea, lockArea, unlockArea)
  details: string | null;
  timestamp: number;
}

// A locked rectangle of the canvas (FR-17): cells x0..x1, y0..y1, both ends included. Only
// administrators place inside an active one (removed_at null).
export interface CanvasLockRow {
  id: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  created_by: number;
  created_at: number;
  removed_by: number | null;
  removed_at: number | null;
}

// What a placement is checked against, besides the request id (appendEventOnce).
export interface PlacementRules {
  // The cooldown in milliseconds; 0 or left out: no check (seed scripts, administrators)
  cooldownMs?: number;
  // True for an administrator (FR-14): places inside locked areas too. Left out, a pixel
  // inside an active lock is refused, whoever places it.
  ignoreLocks?: boolean;
}

// Thrown by appendEvent when the pixel is inside an active lock and the placement does not
// ignore locks: nothing was written. lock is the first lock (lowest id) that holds the cell.
export class LockedError extends Error {
  constructor(readonly lock: CanvasLockRow) {
    super(`Cell is inside locked area ${lock.id}`);
    this.name = 'LockedError';
  }
}

// Thrown by restoreArea when the moment is not in the log: an eventId above the last one.
// Nothing was written.
export class UnknownEventError extends Error {
  constructor(
    readonly eventId: number,
    readonly lastEventId: number
  ) {
    super(`There is no event ${eventId}, the last one is ${lastEventId}`);
    this.name = 'UnknownEventError';
  }
}

// Thrown by restoreArea when the moment is a time outside the log: before its first event
// (most likely seconds given for milliseconds; the empty canvas is eventId 0) or after now.
// firstAt is the time of the first event, null for an empty log. Nothing was written.
export class MomentOutOfRangeError extends Error {
  constructor(
    readonly at: number,
    readonly firstAt: number | null,
    readonly now: number
  ) {
    super(`The moment ${at} is outside the log (${firstAt ?? 'no events'} .. ${now})`);
    this.name = 'MomentOutOfRangeError';
  }
}

// The moment an area is restored to: an event id (0: before the first event), or a time
// (Unix ms), which means the newest event with timestamp <= at (by id, see restoreArea).
export type RestoreMoment = { eventId: number } | { at: number };

export interface RestoreOptions {
  // The colour for cells that had no colour at the moment and have one now; null or left out:
  // they keep their colour. A cell with no colour then and now is left alone either way.
  blankColorId?: number | null;
  // Work out what would change and write nothing, not even to the admin log
  dryRun?: boolean;
}

// One user's pixels in an area after a moment
export interface AreaAuthor {
  userId: number;
  pixels: number;
  // Their first pixel in the area after the moment: a restore to firstEventId - 1 undoes all
  // of theirs, and nothing before it
  firstEventId: number;
  firstAt: number;
  lastAt: number;
}

// What restoreArea did. events are the new events in id order (ids are contiguous: one
// writer, one transaction); none in a dry run. toEventId is the moment the area went back to.
export interface RestoredArea {
  toEventId: number;
  // The time of that event (Unix ms); null for 0, the empty canvas
  toEventAt: number | null;
  // Who placed pixels in the area after the moment, most pixels first: what the restore would
  // undo. Only in a dry run (null otherwise): it reads every pixel of the area after the moment.
  changedBy: AreaAuthor[] | null;
  events: EventRow[];
  // How many cells differ from the moment (and the blank colour): written, or in a dry run
  // would be written
  changes: number;
  // Cells of the area that had no colour at the moment and have one now: painted blankColorId,
  // or left as they are without it
  blankCells: number;
  // The id of the admin_log row; null in a dry run
  logId: number | null;
}

// Thrown by appendEvent when the user placed a pixel less than the cooldown ago: nothing was
// written. nextPlacementAt (Unix ms) is when the next one will be accepted.
export class CooldownError extends Error {
  constructor(readonly nextPlacementAt: number) {
    super(`Cooldown until ${nextPlacementAt}`);
    this.name = 'CooldownError';
  }
}

// Thrown by appendEvent when the user already has an event with this request_id, but for
// another position or color: the id was reused for a different pixel. Nothing was written.
// eventId is the event of the first request.
export class RequestIdReusedError extends Error {
  constructor(readonly eventId: number) {
    super(`Request id already used for event ${eventId}`);
    this.name = 'RequestIdReusedError';
  }
}

// What a token from an email is for
export type EmailTokenPurpose = 'verify' | 'reset';

export interface EventRow {
  id: number;
  user_id: number;
  color_id: number;
  position: number;
  timestamp: number;
}

export interface NewEvent {
  user_id: number;
  color_id: number;
  position: number;
  // The id the client gave this placement (POST /api/pixels, MP-71). A second event of the
  // same user with the same id is never written: see appendEventOnce. Left out: no check.
  request_id?: string | null;
}

// What appendEventOnce did: id and timestamp of the event in the log; repeated is true when
// the request was a repeat and the event is the one of the first request (nothing written).
export interface AppendedEvent {
  id: number;
  timestamp: number;
  repeated: boolean;
}

// The columns of EventRow. The request id stays inside the database: it is not part of the
// canvas, the live stream or the history.
const EVENT_COLUMNS = 'id, user_id, color_id, position, timestamp';

export interface WaitlistRow {
  id: number;
  email: string;
  token: string;
  created_at: number;
  confirmed_at: number | null;
}

// DB_PATH is required, there is no default. A relative value is resolved against the
// repository root (not the cwd), so the backend, the db scripts, the tools and the MCP
// server open the same file whichever directory they start from.
// Locally it comes from .env (see .env.example), in Docker from ENV.
export function resolveDbPath(): string {
  const fromEnv = process.env.DB_PATH;
  if (fromEnv) return resolveFromRoot(fromEnv);

  throw new Error('resolveDbPath: DB_PATH must be set');
}

// Opens an existing database, never creates one: a wrong DB_PATH must fail loudly
// instead of starting the app on an empty file. Create it with db:setup.
export function openDb(filePath: string): Db {
  if (!fs.existsSync(filePath)) {
    throw new Error(`openDb: Database file not found: ${filePath}`);
  }
  return configureDb(new Database(filePath, { fileMustExist: true }));
}

// Per connection settings, shared by openDb and the db:setup script.
export function configureDb(db: Db): Db {
  // journal_mode is stored in the file, the others are per connection,
  // so everything is set on every open. busy_timeout goes first: switching
  // to WAL needs a lock and must wait for other processes instead of failing.
  // WAL does not work on network file systems (NFS/SMB); in Docker use a
  // named volume for the DB directory, not a bind mount (e.g. on macOS).
  db.pragma('busy_timeout = 5000');
  db.pragma('journal_mode = WAL');
  db.pragma('synchronous = NORMAL');
  db.pragma('foreign_keys = ON');
  return db;
}

// The database version is the number of the last applied migration. SQLite keeps it
// in the header of the file as PRAGMA user_version ("user" here means "set by the
// application", it has nothing to do with the users table). The name is fixed by
// SQLite, so these two functions are the only place that mentions it.
export function getDbVersion(db: Db): number {
  return db.pragma('user_version', { simple: true }) as number;
}

// Thin data access layer over an already opened and migrated database.
export class MifDb {
  private readonly insertEvent;
  private readonly selectEventsAfter;
  private readonly selectEventsBetween;
  private readonly selectEventTimestamp;
  private readonly selectPixelHistory;
  private readonly selectLastEventId;
  private readonly selectCanvasSize;
  private readonly selectPalette;
  private readonly healthQuery;
  private readonly appendTx;
  private readonly upsertWaitlist;
  private readonly selectWaitlistByEmail;
  private readonly updateWaitlistConfirmed;
  private readonly deleteWaitlistToken;
  private readonly deletePendingWaitlist;
  private readonly selectUserByEmail;
  private readonly selectUserByClerkId;
  private readonly selectUserById;
  private readonly upsertClerkUserTx;
  private readonly registerUserTx;
  private readonly upsertVerifiedUser;
  private readonly insertEmailToken;
  private readonly selectEmailToken;
  private readonly insertSession;
  private readonly selectSessionUser;
  private readonly updateSessionSeen;
  private readonly deleteSessionByHash;
  private readonly verifyEmailTx;
  private readonly resetPasswordTx;
  private readonly changePasswordTx;
  private readonly removeExpiredAuthTx;
  private readonly syncAdminsTx;
  private readonly selectAccounts;
  private readonly selectAccount;
  private readonly blockUserTx;
  private readonly unblockUserTx;
  private readonly endUserSessionsTx;
  private readonly deleteAccountTx;
  private readonly selectAdminLog;
  private readonly selectLastPlacement;
  private readonly selectEventByRequest;
  private readonly selectPixelCooldown;
  private readonly setPixelCooldownTx;
  private readonly selectLockAt;
  private readonly selectActiveLocks;
  private readonly lockAreaTx;
  private readonly unlockAreaTx;
  private readonly restoreAreaTx;

  constructor(private readonly db: Db) {
    this.insertEvent = db.prepare(
      `INSERT INTO events (user_id, color_id, position, timestamp, request_id)
            VALUES (?, ?, ?, ?, ?)`
    );
    this.selectEventsAfter = db.prepare(
      `SELECT ${EVENT_COLUMNS} FROM events WHERE id > ? ORDER BY id`
    );
    this.selectEventsBetween = db.prepare(
      `SELECT ${EVENT_COLUMNS} FROM events WHERE id > ? AND id <= ? ORDER BY id`
    );
    this.selectEventTimestamp = db.prepare(`SELECT timestamp FROM events WHERE id = ?`);
    this.selectPixelHistory = db.prepare(
      `SELECT ${EVENT_COLUMNS} FROM events WHERE position = ? ORDER BY id DESC LIMIT ?`
    );
    this.selectLastEventId = db.prepare(`SELECT COALESCE(MAX(id), 0) AS id FROM events`);
    this.selectCanvasSize = db.prepare('SELECT width, height FROM canvas');
    this.selectPalette = db.prepare('SELECT color_id AS id, text AS color FROM palette');
    this.healthQuery = db.prepare('SELECT 1');

    // A repeated signup keeps the token (the link in an earlier email still works) and, while
    // the address is pending, restarts the confirmation period.
    this.upsertWaitlist = db.prepare(
      `INSERT INTO waitlist (email, token, created_at) VALUES (?, ?, ?)
         ON CONFLICT (email) DO UPDATE SET created_at = excluded.created_at
           WHERE confirmed_at IS NULL
         RETURNING *`
    );
    this.selectWaitlistByEmail = db.prepare('SELECT * FROM waitlist WHERE email = ?');
    // Confirming twice keeps the first time. A pending row older than the cutoff is not confirmed.
    this.updateWaitlistConfirmed = db.prepare(
      `UPDATE waitlist SET confirmed_at = COALESCE(confirmed_at, ?)
         WHERE token = ? AND (confirmed_at IS NOT NULL OR created_at >= ?)`
    );
    this.deleteWaitlistToken = db.prepare('DELETE FROM waitlist WHERE token = ?');
    this.deletePendingWaitlist = db.prepare(
      'DELETE FROM waitlist WHERE confirmed_at IS NULL AND created_at < ?'
    );

    this.selectUserByEmail = db.prepare('SELECT * FROM users WHERE email = ?');
    this.selectUserByClerkId = db.prepare('SELECT * FROM users WHERE clerk_user_id = ?');
    this.selectUserById = db.prepare('SELECT * FROM users WHERE id = ?');
    const insertClerkUser = db.prepare(
      `INSERT INTO users (clerk_user_id, email, created_at, verified_at)
         VALUES (?, ?, ?, ?)
         RETURNING *`
    );
    const updateClerkUserEmail = db.prepare(
      `UPDATE users
         SET email = ?, verified_at = COALESCE(verified_at, ?)
         WHERE id = ?
         RETURNING *`
    );
    const linkClerkUser = db.prepare(
      `UPDATE users
         SET clerk_user_id = ?, verified_at = COALESCE(verified_at, ?)
         WHERE id = ?
         RETURNING *`
    );
    this.upsertClerkUserTx = db.transaction(
      (clerkUserId: string, email: string, now: number): UserRow => {
        const normalized = email.trim().toLowerCase();
        const byClerk = this.selectUserByClerkId.get(clerkUserId) as UserRow | undefined;
        if (byClerk) {
          if (byClerk.email !== normalized || byClerk.verified_at === null) {
            return updateClerkUserEmail.get(normalized, now, byClerk.id) as UserRow;
          }
          return byClerk;
        }
        const byEmail = this.selectUserByEmail.get(normalized) as UserRow | undefined;
        if (byEmail) {
          return linkClerkUser.get(clerkUserId, now, byEmail.id) as UserRow;
        }
        return insertClerkUser.get(clerkUserId, normalized, now, now) as UserRow;
      }
    );
    // A repeated registration of an address that is not verified yet replaces the password and
    // restarts the day it has to be verified in. A verified account is left alone (no row back).
    const upsertPendingUser = db.prepare(
      `INSERT INTO users (email, password_hash, created_at) VALUES (?, ?, ?)
         ON CONFLICT (email) DO UPDATE
           SET password_hash = excluded.password_hash, created_at = excluded.created_at
           WHERE verified_at IS NULL
         RETURNING *`
    );
    this.upsertVerifiedUser = db.prepare(
      `INSERT INTO users (email, password_hash, created_at, verified_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (email) DO UPDATE
           SET password_hash = excluded.password_hash,
               verified_at = COALESCE(verified_at, excluded.verified_at)
         RETURNING *`
    );
    this.insertEmailToken = db.prepare(
      'INSERT INTO email_tokens (token_hash, user_id, purpose, expires_at) VALUES (?, ?, ?, ?)'
    );
    this.selectEmailToken = db.prepare(
      'SELECT user_id FROM email_tokens WHERE token_hash = ? AND purpose = ? AND expires_at > ?'
    );
    this.insertSession = db.prepare(
      `INSERT INTO sessions (token_hash, user_id, created_at, expires_at, last_seen_at)
         VALUES (?, ?, ?, ?, ?)`
    );
    this.selectSessionUser = db.prepare(
      `SELECT u.*, s.last_seen_at AS session_last_seen_at
         FROM sessions s JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ? AND s.expires_at > ?`
    );
    this.updateSessionSeen = db.prepare(
      'UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?'
    );
    this.deleteSessionByHash = db.prepare('DELETE FROM sessions WHERE token_hash = ?');

    const setVerified = db.prepare(
      'UPDATE users SET verified_at = COALESCE(verified_at, ?) WHERE id = ?'
    );
    const setPassword = db.prepare(
      'UPDATE users SET password_hash = ? WHERE id = ? AND email IS NOT NULL'
    );
    const deleteTokensOf = db.prepare('DELETE FROM email_tokens WHERE user_id = ?');
    const deleteVerifyTokensOf = db.prepare(
      `DELETE FROM email_tokens WHERE user_id = ? AND purpose = 'verify'`
    );
    const deleteSessionsOf = db.prepare('DELETE FROM sessions WHERE user_id = ?');
    const deleteOtherSessionsOf = db.prepare(
      'DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?'
    );
    const deleteExpiredSessions = db.prepare('DELETE FROM sessions WHERE expires_at <= ?');
    const deleteExpiredTokens = db.prepare('DELETE FROM email_tokens WHERE expires_at <= ?');
    // Run after the expired tokens are gone: a token left means a link that still works.
    // A blocked account stays, or the block would lift itself after a day; so does one the
    // admin log refers to (the log keeps its rows, and they point at the user).
    const deleteUnverifiedUsers = db.prepare(
      `DELETE FROM users
         WHERE email IS NOT NULL AND verified_at IS NULL AND created_at < ?
           AND banned_at IS NULL
           AND NOT EXISTS (SELECT 1 FROM email_tokens t WHERE t.user_id = users.id)
           AND NOT EXISTS (SELECT 1 FROM admin_log l
                             WHERE l.target_user_id = users.id OR l.admin_id = users.id)`
    );

    // Links from earlier emails stop working: the address is verified only through the email
    // of the registration whose password the account now has.
    this.registerUserTx = db.transaction(
      (email: string, passwordHash: string, now: number): UserRow | undefined => {
        const row = upsertPendingUser.get(email, passwordHash, now) as UserRow | undefined;
        if (row) deleteVerifyTokensOf.run(row.id);
        return row;
      }
    );

    // The token is checked and used up in one step, so it works once.
    this.verifyEmailTx = db.transaction((tokenHash: string, now: number): UserRow | undefined => {
      const token = this.selectEmailToken.get(tokenHash, 'verify', now) as
        { user_id: number } | undefined;
      if (!token) return undefined;
      setVerified.run(now, token.user_id);
      deleteVerifyTokensOf.run(token.user_id);
      return this.selectUserById.get(token.user_id) as UserRow;
    });

    // The new password, the used-up token and the closed sessions must change together.
    this.resetPasswordTx = db.transaction(
      (tokenHash: string, passwordHash: string, now: number): UserRow | undefined => {
        const token = this.selectEmailToken.get(tokenHash, 'reset', now) as
          { user_id: number } | undefined;
        if (!token) return undefined;
        setPassword.run(passwordHash, token.user_id);
        // The link came by email, so the address is verified too
        setVerified.run(now, token.user_id);
        deleteTokensOf.run(token.user_id);
        deleteSessionsOf.run(token.user_id);
        return this.selectUserById.get(token.user_id) as UserRow;
      }
    );

    this.changePasswordTx = db.transaction(
      (userId: number, passwordHash: string, keepSessionHash: string): void => {
        setPassword.run(passwordHash, userId);
        deleteTokensOf.run(userId);
        deleteOtherSessionsOf.run(userId, keepSessionHash);
      }
    );

    this.removeExpiredAuthTx = db.transaction((now: number, unverifiedBefore: number) => ({
      sessions: deleteExpiredSessions.run(now).changes,
      tokens: deleteExpiredTokens.run(now).changes,
      users: deleteUnverifiedUsers.run(unverifiedBefore).changes,
    }));

    // The administrators are the verified accounts with these addresses (a JSON list), nobody else
    const demoteAdmins = db.prepare(
      `UPDATE users SET role = 'user'
         WHERE role = 'admin'
           AND (email IS NULL OR email NOT IN (SELECT value FROM json_each(?)))`
    );
    const promoteAdmins = db.prepare(
      `UPDATE users SET role = 'admin'
         WHERE role = 'user' AND verified_at IS NOT NULL
           AND email IN (SELECT value FROM json_each(?))`
    );
    this.syncAdminsTx = db.transaction((emails: string) => ({
      demoted: demoteAdmins.run(emails).changes,
      promoted: promoteAdmins.run(emails).changes,
    }));

    const accountColumns = `u.*, (SELECT count(*) FROM sessions s
                                    WHERE s.user_id = u.id AND s.expires_at > @now) AS sessions`;
    this.selectAccounts = db.prepare(
      `SELECT ${accountColumns} FROM users u
         WHERE u.email IS NOT NULL AND (u.email LIKE @pattern ESCAPE '\\' OR u.id = @id)
         ORDER BY u.id = @id DESC, u.email LIMIT @limit`
    );
    // Only accounts: a system user or a deleted account has no address
    this.selectAccount = db.prepare(
      `SELECT ${accountColumns} FROM users u WHERE u.id = @userId AND u.email IS NOT NULL`
    );
    const insertAdminLog = db.prepare(
      `INSERT INTO admin_log (admin_id, action, target_user_id, details, timestamp)
         VALUES (?, ?, ?, ?, ?)`
    );
    const setBlocked = db.prepare(
      'UPDATE users SET banned_at = ?, ban_reason = ? WHERE id = ? AND email IS NOT NULL'
    );

    // The block, the closed sessions and the log entry change together.
    this.blockUserTx = db.transaction(
      (adminId: number, userId: number, reason: string, now: number): boolean => {
        if (setBlocked.run(now, reason, userId).changes === 0) return false;
        deleteSessionsOf.run(userId);
        insertAdminLog.run(adminId, 'block', userId, reason, now);
        return true;
      }
    );
    this.unblockUserTx = db.transaction((adminId: number, userId: number, now: number): boolean => {
      if (setBlocked.run(null, null, userId).changes === 0) return false;
      insertAdminLog.run(adminId, 'unblock', userId, null, now);
      return true;
    });
    this.endUserSessionsTx = db.transaction(
      (adminId: number, userId: number, now: number): number | undefined => {
        if (!this.selectAccount.get({ now, userId })) return undefined;
        const ended = deleteSessionsOf.run(userId).changes;
        insertAdminLog.run(adminId, 'end_sessions', userId, null, now);
        return ended;
      }
    );

    // The row stays, because the event log and the admin log refer to it, but nothing in it
    // says whose it was: no address, no password. The address leaves the waitlist too.
    const emptyUser = db.prepare(
      `UPDATE users
         SET clerk_user_id = NULL, email = NULL, password_hash = NULL, verified_at = NULL,
             role = 'user', banned_at = NULL, ban_reason = NULL
         WHERE id = ?`
    );
    const deleteWaitlistEmail = db.prepare('DELETE FROM waitlist WHERE email = ?');
    this.deleteAccountTx = db.transaction((userId: number): boolean => {
      const user = this.selectUserById.get(userId) as UserRow | undefined;
      if (!user || user.email === null) return false;
      deleteSessionsOf.run(userId);
      deleteTokensOf.run(userId);
      deleteWaitlistEmail.run(user.email);
      emptyUser.run(userId);
      return true;
    });
    this.selectAdminLog = db.prepare('SELECT * FROM admin_log ORDER BY id DESC LIMIT ?');

    // The newest event of a user: the highest id, not the highest timestamp, so a clock that
    // went back does not make an older pixel count as the last one. Uses events_user_id.
    this.selectLastPlacement = db.prepare(
      'SELECT timestamp FROM events WHERE user_id = ? ORDER BY id DESC LIMIT 1'
    );

    // The event of a user with a request id (MP-71). Uses events_user_request_id.
    this.selectEventByRequest = db.prepare(
      `SELECT id, color_id, position, timestamp FROM events
        WHERE user_id = ? AND request_id = ?`
    );

    // The first active lock that holds a cell. The lock is stored in cells (x, y) and the event
    // has a position (y * width + x, shared/src/position.ts), so the cell is worked out from
    // the width of the canvas. better-sqlite3 binds a JS number as REAL, so the position is
    // cast first: / must be integer division, or the last row of a lock would not count. Few
    // locks exist at a time, so this reads them all without an index.
    this.selectLockAt = db.prepare(
      `SELECT l.* FROM canvas_locks l, canvas c,
              (SELECT CAST(@position AS INTEGER) AS position) p
        WHERE l.removed_at IS NULL
          AND p.position % c.width BETWEEN l.x0 AND l.x1
          AND p.position / c.width BETWEEN l.y0 AND l.y1
        ORDER BY l.id LIMIT 1`
    );

    // The check of the cooldown and the event are one transaction: two requests at once (two
    // tabs, a script) cannot both see "no pixel yet" and both insert. Node runs one request
    // at a time, but the transaction also holds against another process writing (appendEvent
    // starts it IMMEDIATE, so the write lock is taken before the read).
    // A repeated request id is looked up first, in the same transaction: the repeat of a pixel
    // that was placed is answered with that pixel, not refused for the cooldown it started.
    // The unique index events_user_request_id backs this up: a second insert with the same id
    // fails in the database even if this lookup were skipped.
    // A locked area (FR-17) is checked in the same transaction as well, before the cooldown: a
    // lock added a moment ago refuses the very next pixel, and a pixel refused for the lock
    // does not tell its user to wait for nothing.
    this.appendTx = db.transaction(
      (event: NewEvent, now: number, rules: PlacementRules): AppendedEvent => {
        const cooldownMs = rules.cooldownMs ?? 0;
        const requestId = event.request_id ?? null;
        if (requestId !== null) {
          const first = this.selectEventByRequest.get(event.user_id, requestId) as
            Pick<EventRow, 'id' | 'color_id' | 'position' | 'timestamp'> | undefined;
          if (first) {
            if (first.position !== event.position || first.color_id !== event.color_id) {
              throw new RequestIdReusedError(first.id);
            }
            return { id: first.id, timestamp: first.timestamp, repeated: true };
          }
        }
        if (!rules.ignoreLocks) {
          const lock = this.selectLockAt.get({ position: event.position }) as
            CanvasLockRow | undefined;
          if (lock) throw new LockedError(lock);
        }
        if (cooldownMs > 0) {
          const last = this.selectLastPlacement.get(event.user_id) as
            { timestamp: number } | undefined;
          if (last && now < last.timestamp + cooldownMs) {
            throw new CooldownError(last.timestamp + cooldownMs);
          }
        }
        const result = this.insertEvent.run(
          event.user_id,
          event.color_id,
          event.position,
          now,
          requestId
        );
        return { id: Number(result.lastInsertRowid), timestamp: now, repeated: false };
      }
    );

    this.selectPixelCooldown = db.prepare('SELECT pixel_cooldown_ms FROM settings WHERE id = 0');
    const updatePixelCooldown = db.prepare(
      'UPDATE settings SET pixel_cooldown_ms = ? WHERE id = 0'
    );
    // The setting and its log entry change together.
    this.setPixelCooldownTx = db.transaction(
      (adminId: number, cooldownMs: number | null, now: number): void => {
        updatePixelCooldown.run(cooldownMs);
        insertAdminLog.run(
          adminId,
          'set_cooldown',
          null,
          cooldownMs === null ? null : String(cooldownMs),
          now
        );
      }
    );

    this.selectActiveLocks = db.prepare(
      'SELECT * FROM canvas_locks WHERE removed_at IS NULL ORDER BY id'
    );
    const insertLock = db.prepare(
      `INSERT INTO canvas_locks (x0, y0, x1, y1, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?) RETURNING *`
    );
    const removeLock = db.prepare(
      `UPDATE canvas_locks SET removed_by = ?, removed_at = ?
         WHERE id = ? AND removed_at IS NULL RETURNING *`
    );
    const selectSameLock = db.prepare(
      `SELECT * FROM canvas_locks
        WHERE removed_at IS NULL AND x0 = ? AND y0 = ? AND x1 = ? AND y1 = ?
        ORDER BY id LIMIT 1`
    );
    // The lock and its log entry change together. The same area locked again is the lock in
    // force, not a second one that would keep the area locked after one is lifted.
    this.lockAreaTx = db.transaction(
      (
        adminId: number,
        area: CanvasArea,
        now: number
      ): { lock: CanvasLockRow; created: boolean } => {
        const same = selectSameLock.get(area.x0, area.y0, area.x1, area.y1) as
          CanvasLockRow | undefined;
        if (same) return { lock: same, created: false };
        const lock = insertLock.get(
          area.x0,
          area.y0,
          area.x1,
          area.y1,
          adminId,
          now
        ) as CanvasLockRow;
        insertAdminLog.run(adminId, 'lock', null, JSON.stringify({ lockId: lock.id, area }), now);
        return { lock, created: true };
      }
    );
    this.unlockAreaTx = db.transaction(
      (adminId: number, lockId: number, now: number): CanvasLockRow | undefined => {
        const lock = removeLock.get(adminId, now, lockId) as CanvasLockRow | undefined;
        if (!lock) return undefined;
        const { x0, y0, x1, y1 } = lock;
        insertAdminLog.run(
          adminId,
          'unlock',
          null,
          JSON.stringify({ lockId, area: { x0, y0, x1, y1 } }),
          now
        );
        return lock;
      }
    );

    // The newest event with timestamp <= at, by id: the log is ordered by id, and a clock that
    // went back must not move the moment past later events. Reads backwards from the last
    // event, so a recent moment is found after a few rows.
    const selectEventAt = db.prepare(
      'SELECT id FROM events WHERE timestamp <= ? ORDER BY id DESC LIMIT 1'
    );
    const selectFirstEventAt = db.prepare('SELECT timestamp FROM events ORDER BY id LIMIT 1');
    // The colour of a cell at a moment (its newest event with id <= @upTo) and now (its newest
    // event); NULL when it had none. Two steps down events_position.
    const selectCellColors = db.prepare(
      `SELECT
         (SELECT color_id FROM events WHERE position = @position AND id <= @upTo
           ORDER BY id DESC LIMIT 1) AS past,
         (SELECT color_id FROM events WHERE position = @position
           ORDER BY id DESC LIMIT 1) AS current`
    );
    // The pixels placed in one row of an area after a moment, by user: a range of
    // events_position. The restore reads it before it writes, so its own pixels are not counted.
    const selectRowAuthors = db.prepare(
      `SELECT user_id AS userId, COUNT(*) AS pixels, MIN(id) AS firstEventId, MIN(timestamp) AS firstAt,
              MAX(timestamp) AS lastAt
         FROM events WHERE position BETWEEN @from AND @to AND id > @upTo GROUP BY user_id`
    );
    const selectEventTimestamp = db.prepare('SELECT timestamp FROM events WHERE id = ?');
    // Reads the past colours and writes the changed cells in one transaction, started IMMEDIATE
    // (restoreArea): no pixel can come between the read and the write, and the events, whose
    // ids are contiguous, and the log entry are written together or not at all.
    this.restoreAreaTx = db.transaction(
      (
        adminId: number,
        area: CanvasArea,
        moment: RestoreMoment,
        { blankColorId = null, dryRun = false }: RestoreOptions,
        now: number
      ): RestoredArea => {
        const { width, height } = this.getCanvasSize();
        const { x0, y0, x1, y1 } = area;
        if (!(x0 >= 0 && y0 >= 0 && x0 <= x1 && y0 <= y1 && x1 < width && y1 < height)) {
          throw new RangeError(`Area ${JSON.stringify(area)} is not an area of the canvas`);
        }
        const lastEventId = (this.selectLastEventId.get() as { id: number }).id;
        let toEventId: number;
        if ('eventId' in moment) {
          if (moment.eventId < 0) throw new RangeError(`eventId ${moment.eventId} is negative`);
          if (moment.eventId > lastEventId) {
            throw new UnknownEventError(moment.eventId, lastEventId);
          }
          toEventId = moment.eventId;
        } else {
          const firstAt =
            (selectFirstEventAt.get() as { timestamp: number } | undefined)?.timestamp ?? null;
          if (firstAt === null || moment.at < firstAt || moment.at > now) {
            throw new MomentOutOfRangeError(moment.at, firstAt, now);
          }
          toEventId = (selectEventAt.get(moment.at) as { id: number } | undefined)?.id ?? 0;
        }
        const toEventAt =
          toEventId === 0
            ? null
            : (selectEventTimestamp.get(toEventId) as { timestamp: number }).timestamp;
        const authors = new Map<number, AreaAuthor>();
        for (let y = area.y0; dryRun && y <= area.y1; y += 1) {
          const rows = selectRowAuthors.all({
            from: y * width + area.x0,
            to: y * width + area.x1,
            upTo: toEventId,
          }) as AreaAuthor[];
          for (const row of rows) {
            const seen = authors.get(row.userId);
            authors.set(
              row.userId,
              seen
                ? {
                    userId: row.userId,
                    pixels: seen.pixels + row.pixels,
                    firstEventId: Math.min(seen.firstEventId, row.firstEventId),
                    firstAt: Math.min(seen.firstAt, row.firstAt),
                    lastAt: Math.max(seen.lastAt, row.lastAt),
                  }
                : row
            );
          }
        }
        const changedBy = dryRun
          ? [...authors.values()].sort((a, b) => b.pixels - a.pixels || a.userId - b.userId)
          : null;
        const events: EventRow[] = [];
        let changes = 0;
        let blankCells = 0;
        for (let y = area.y0; y <= area.y1; y += 1) {
          for (let x = area.x0; x <= area.x1; x += 1) {
            const position = y * width + x;
            const { past, current } = selectCellColors.get({ position, upTo: toEventId }) as {
              past: number | null;
              current: number | null;
            };
            // No colour then and none now: the cell already looks as it did
            if (past === null && current === null) continue;
            if (past === null) blankCells += 1;
            const color = past ?? blankColorId;
            if (color === null || color === current) continue;
            changes += 1;
            if (dryRun) continue;
            const id = Number(
              this.insertEvent.run(adminId, color, position, now, null).lastInsertRowid
            );
            events.push({ id, user_id: adminId, color_id: color, position, timestamp: now });
          }
        }
        if (dryRun) {
          return { toEventId, toEventAt, changedBy, events, changes, blankCells, logId: null };
        }
        const details = {
          area,
          toEventId,
          ...('at' in moment ? { at: moment.at } : {}),
          blankColorId,
          blankCells,
          written: events.length,
          ...(events.length > 0
            ? { firstEventId: events[0].id, lastEventId: events[events.length - 1].id }
            : {}),
        };
        const logId = Number(
          insertAdminLog.run(adminId, 'restore', null, JSON.stringify(details), now).lastInsertRowid
        );
        return { toEventId, toEventAt, changedBy: null, events, changes, blankCells, logId };
      }
    );
  }

  checkHealth(): void {
    this.healthQuery.get();
  }

  getCanvasSize(): CanvasSize {
    const wh = this.selectCanvasSize.get() as CanvasSize | undefined;
    if (!wh) throw new Error('getCanvasSize: canvas size is not set');
    return wh;
  }

  getPalette(): PaletteColor[] {
    return this.selectPalette.all() as PaletteColor[];
  }

  // Appends an event to the log and returns its id. Unless rules.ignoreLocks, a pixel inside an
  // active lock throws LockedError. With rules.cooldownMs it then checks the user's last event
  // and throws CooldownError if that is less than the cooldown ago; 0 (the seed scripts,
  // administrators) places without a check. Nothing is written when it throws.
  // Throws if entry violates the schema constraints.
  // With a request_id see appendEventOnce; this returns the id of the first event then.
  appendEvent(event: NewEvent, now: number = Date.now(), rules: PlacementRules = {}): number {
    return this.appendEventOnce(event, now, rules).id;
  }

  // appendEvent that also says whether anything was written. When the user already has an
  // event with event.request_id, nothing is written and that event comes back with
  // repeated = true, without a cooldown check: the request is a repeat of one that was placed.
  // It throws RequestIdReusedError instead when that event has another position or color.
  appendEventOnce(
    event: NewEvent,
    now: number = Date.now(),
    rules: PlacementRules = {}
  ): AppendedEvent {
    return this.appendTx.immediate(event, now, rules);
  }

  // The locks in force, oldest first.
  getActiveLocks(): CanvasLockRow[] {
    return this.selectActiveLocks.all() as CanvasLockRow[];
  }

  // Locks an area (FR-17): from the next pixel on, only placements that ignore locks (the
  // administrators) go in there. Written to the admin log. An area with a lock in force over
  // exactly the same cells gets that lock back (created false), and nothing is written. The
  // caller checks the area is on the canvas; the database only refuses corners in the wrong
  // order.
  lockArea(
    adminId: number,
    area: CanvasArea,
    now: number = Date.now()
  ): { lock: CanvasLockRow; created: boolean } {
    return this.lockAreaTx.immediate(adminId, area, now);
  }

  // Lifts a lock, written to the admin log. Undefined when there is no such lock or it was
  // lifted already (nothing is written then).
  unlockArea(adminId: number, lockId: number, now: number = Date.now()): CanvasLockRow | undefined {
    return this.unlockAreaTx.immediate(adminId, lockId, now);
  }

  // Puts an area back the way it was at a moment (FR-15): every cell whose colour now differs
  // from its colour then gets a new event by the administrator, with this timestamp. Nothing is
  // deleted: the history keeps the pixels that are undone (ADR-0001). A cell that was never
  // painted at the moment gets blankColorId, or is left as it is when that is null; there is
  // no event for "unpainted". Locks do not apply (an administrator places). Written to the
  // admin log with the area, the moment and the ids of the new events.
  // Throws RangeError for an area off the canvas (or corners the wrong way round) or a negative
  // eventId, UnknownEventError for an eventId after the last event, MomentOutOfRangeError for
  // a time before the first event or after now; then nothing is written. With options.dryRun nothing is written either, and the answer
  // says what would change. The caller keeps the area small: every cell is read, and every
  // changed one becomes an event.
  // To undo a restore, restore the same area to firstEventId - 1 of its events: cells it gave
  // the blank colour keep a colour, since "never painted" cannot be written.
  restoreArea(
    adminId: number,
    area: CanvasArea,
    moment: RestoreMoment,
    options: RestoreOptions = {},
    now: number = Date.now()
  ): RestoredArea {
    return this.restoreAreaTx.immediate(adminId, area, moment, options, now);
  }

  // When the user placed their last pixel (Unix ms), undefined if never.
  getLastPlacementAt(userId: number): number | undefined {
    return (this.selectLastPlacement.get(userId) as { timestamp: number } | undefined)?.timestamp;
  }

  // The cooldown an administrator has set, in milliseconds; null if none has (the server then
  // uses PIXEL_COOLDOWN_SECONDS).
  getPixelCooldownMs(): number | null {
    const row = this.selectPixelCooldown.get() as { pixel_cooldown_ms: number | null } | undefined;
    return row?.pixel_cooldown_ms ?? null;
  }

  // Sets the cooldown (FR-16), or with null goes back to the server's setting, and writes it
  // to the admin log.
  setPixelCooldownMs(adminId: number, cooldownMs: number | null, now: number = Date.now()): void {
    this.setPixelCooldownTx(adminId, cooldownMs, now);
  }

  getLastEventId(): number {
    return (this.selectLastEventId.get() as { id: number }).id;
  }

  // Events with id greater than afterId, used for catching up after a reconnect.
  getEventsAfter(afterId: number): EventRow[] {
    return this.selectEventsAfter.all(afterId) as EventRow[];
  }

  // Events with ids in (afterId, toId], in order: what a reconnecting client missed up to the
  // last event the server has sent (catch-up, docs/api.md).
  getEventsBetween(afterId: number, toId: number): EventRow[] {
    return this.selectEventsBetween.all(afterId, toId) as EventRow[];
  }

  // The timestamp of one event, undefined when there is no event with that id. A client's
  // checkpoint is valid only when both match (ADR-0003: ids can be reused after a restore).
  getEventTimestamp(id: number): number | undefined {
    return (this.selectEventTimestamp.get(id) as { timestamp: number } | undefined)?.timestamp;
  }

  // Events of one cell (see toPosition), newest first, through the index events_position.
  getPixelHistory(position: number, limit: number): EventRow[] {
    return this.selectPixelHistory.all(position, limit) as EventRow[];
  }

  // Streams events one by one, used to rebuild the canvas on server start
  // without loading the whole log into memory.
  iterateEvents(afterId: number): IterableIterator<EventRow> {
    return this.selectEventsAfter.iterate(afterId) as IterableIterator<EventRow>;
  }

  // Adds an address to the waitlist, or returns the existing row (token unchanged). A pending
  // row gets created_at = now again. RETURNING gives no row when a confirmed address is
  // signed up again (the update is skipped), so that row is read separately.
  addToWaitlist(email: string, token: string, now: number = Date.now()): WaitlistRow {
    const row = this.upsertWaitlist.get(email, token, now) as WaitlistRow | undefined;
    if (row) return row;
    return this.selectWaitlistByEmail.get(email) as WaitlistRow;
  }

  // Marks the address with this token as confirmed. False for an unknown token and for a
  // pending row created before notBefore (the link has expired).
  confirmWaitlist(token: string, notBefore: number, now: number = Date.now()): boolean {
    return this.updateWaitlistConfirmed.run(now, token, notBefore).changes > 0;
  }

  // Deletes the address with this token. False if there was none.
  removeFromWaitlist(token: string): boolean {
    return this.deleteWaitlistToken.run(token).changes > 0;
  }

  // Deletes pending rows created before the cutoff and returns how many.
  removeExpiredWaitlist(before: number): number {
    return this.deletePendingWaitlist.run(before).changes;
  }

  // The account with this address (as stored: trimmed, lower case), verified or not.
  findUserByEmail(email: string): UserRow | undefined {
    return this.selectUserByEmail.get(email) as UserRow | undefined;
  }

  // The account linked to this Clerk user id, if any.
  findUserByClerkId(clerkUserId: string): UserRow | undefined {
    return this.selectUserByClerkId.get(clerkUserId) as UserRow | undefined;
  }

  // Finds or creates the local user row for a Clerk user, linking by email if a legacy row
  // already exists. Always marks verified_at so admin role syncing applies immediately.
  upsertClerkUser(clerkUserId: string, email: string, now: number = Date.now()): UserRow {
    return this.upsertClerkUserTx(clerkUserId, email, now);
  }

  // Creates an account that still has to verify its address, or, if the address has one that
  // is not verified yet, replaces its password and drops its earlier 'verify' tokens. pending
  // is false when the address belongs to a verified account: that one is returned unchanged.
  registerUser(
    email: string,
    passwordHash: string,
    now: number = Date.now()
  ): { user: UserRow; pending: boolean } {
    const row = this.registerUserTx(email, passwordHash, now);
    if (row) return { user: row, pending: true };
    return { user: this.selectUserByEmail.get(email) as UserRow, pending: false };
  }

  // Creates an account whose address counts as verified, or, if the address has an account,
  // sets its password (and verifies it). For the development account the backend makes at
  // start; a registration goes through registerUser and the email.
  ensureVerifiedUser(email: string, passwordHash: string, now: number = Date.now()): UserRow {
    return this.upsertVerifiedUser.get(email, passwordHash, now, now) as UserRow;
  }

  // Makes the verified accounts with these addresses administrators and everybody else a
  // user. The list comes from ADMIN_EMAILS: the backend calls this at start and when an
  // address from the list gets verified. Returns how many roles changed.
  syncAdmins(emails: readonly string[]): { promoted: number; demoted: number } {
    return this.syncAdminsTx(JSON.stringify(emails));
  }

  // Accounts whose address contains the text, in the order of the addresses.
  searchUsers(text: string, limit: number, now: number = Date.now()): AdminUserRow[] {
    // % and _ in the text are letters, not wildcards
    const pattern = `%${text.replace(/[\\%_]/g, '\\$&')}%`;
    // A number is also a user id (as in changedBy of a restore): that account comes first
    const id = /^\d{1,15}$/.test(text.trim()) ? Number(text.trim()) : -1;
    return this.selectAccounts.all({ now, pattern, id, limit }) as AdminUserRow[];
  }

  // One account by the id of its user. Undefined for a system user and a deleted account.
  getAccount(userId: number, now: number = Date.now()): AdminUserRow | undefined {
    return this.selectAccount.get({ now, userId }) as AdminUserRow | undefined;
  }

  // Blocks an account (FR-13), closes its sessions and writes it to the admin log.
  // Undefined if there is no such account.
  blockUser(
    adminId: number,
    userId: number,
    reason: string,
    now: number = Date.now()
  ): AdminUserRow | undefined {
    return this.blockUserTx(adminId, userId, reason, now)
      ? this.getAccount(userId, now)
      : undefined;
  }

  unblockUser(adminId: number, userId: number, now: number = Date.now()): AdminUserRow | undefined {
    return this.unblockUserTx(adminId, userId, now) ? this.getAccount(userId, now) : undefined;
  }

  // Signs every browser of an account out. Returns how many sessions ended, undefined if
  // there is no such account.
  endUserSessions(adminId: number, userId: number, now: number = Date.now()): number | undefined {
    return this.endUserSessionsTx(adminId, userId, now);
  }

  // Deletes an account at its owner's request: the address and the password are gone, the
  // sessions closed, the pixels stay in the log without an owner anyone could name. False if
  // there is no such account.
  deleteAccount(userId: number): boolean {
    return this.deleteAccountTx(userId);
  }

  // The latest actions of administrators, newest first.
  getAdminLog(limit: number): AdminLogRow[] {
    return this.selectAdminLog.all(limit) as AdminLogRow[];
  }

  // Stores the hash of a token that goes out in an email.
  addEmailToken(
    tokenHash: string,
    userId: number,
    purpose: EmailTokenPurpose,
    expiresAt: number
  ): void {
    this.insertEmailToken.run(tokenHash, userId, purpose, expiresAt);
  }

  // Is this a token for that purpose that has not expired? It stays usable.
  hasEmailToken(tokenHash: string, purpose: EmailTokenPurpose, now: number = Date.now()): boolean {
    return this.selectEmailToken.get(tokenHash, purpose, now) !== undefined;
  }

  // Uses up a 'verify' token: marks the address of its account as verified and returns the
  // account. Undefined for an unknown, used or expired token.
  verifyEmail(tokenHash: string, now: number = Date.now()): UserRow | undefined {
    return this.verifyEmailTx(tokenHash, now);
  }

  // Uses up a 'reset' token: sets the new password hash and closes every session of the
  // account. Undefined for an unknown, used or expired token.
  resetPassword(
    tokenHash: string,
    passwordHash: string,
    now: number = Date.now()
  ): UserRow | undefined {
    return this.resetPasswordTx(tokenHash, passwordHash, now);
  }

  // Sets a new password hash and closes every session of the account but the one given.
  changePassword(userId: number, passwordHash: string, keepSessionHash: string): void {
    this.changePasswordTx(userId, passwordHash, keepSessionHash);
  }

  createSession(
    tokenHash: string,
    userId: number,
    expiresAt: number,
    now: number = Date.now()
  ): void {
    this.insertSession.run(tokenHash, userId, now, expiresAt, now);
  }

  // The user of a session that has not expired. A blocked user is returned too (banned_at),
  // the caller decides.
  findSession(tokenHash: string, now: number = Date.now()): SessionUserRow | undefined {
    return this.selectSessionUser.get(tokenHash, now) as SessionUserRow | undefined;
  }

  touchSession(tokenHash: string, now: number = Date.now()): void {
    this.updateSessionSeen.run(now, tokenHash);
  }

  // Signs one browser out. False if there was no such session.
  deleteSession(tokenHash: string): boolean {
    return this.deleteSessionByHash.run(tokenHash).changes > 0;
  }

  // Deletes expired sessions and tokens, and accounts created before unverifiedBefore that
  // never verified their address and have no link left that still works (a link sent again
  // later keeps its account until it expires). An account an administrator blocked or acted
  // on is kept. Returns how many of each.
  removeExpiredAuth(
    now: number,
    unverifiedBefore: number
  ): { sessions: number; tokens: number; users: number } {
    return this.removeExpiredAuthTx(now, unverifiedBefore);
  }

  // Online backup that is safe while the server is running.
  backup(destPath: string): Promise<unknown> {
    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    return this.db.backup(destPath);
  }

  close(): void {
    this.db.close();
  }
}
