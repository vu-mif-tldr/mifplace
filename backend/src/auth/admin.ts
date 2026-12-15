import { Router, type RequestHandler, type Response } from 'express';
import {
  MomentOutOfRangeError,
  UnknownEventError,
  type AdminUserRow,
  type CanvasLockRow,
  type RestoreMoment,
  type RestoreOptions,
  type RestoredArea,
} from '@mifplace/db';
import {
  AdminUsersQuerySchema,
  BlockUserRequestSchema,
  LockAreaRequestSchema,
  RestoreAreaRequestSchema,
  SetCooldownRequestSchema,
  zodErrorMessage,
  type AdminCooldownResponse,
  type AdminEndSessionsResponse,
  type AdminLockResponse,
  type AdminLocksResponse,
  type AdminUser,
  type AdminUserResponse,
  type AdminUsersResponse,
  type AuthErrorCode,
  type AuthErrorResponse,
  type CanvasArea,
  type CanvasLock,
  type CanvasSize,
  type RestoreAreaResponse,
} from '@mifplace/shared';
import type { PixelCooldown } from '../cooldown.js';
import { sendHealth, type AdminHealth } from '../health.js';
import { FORM_BODY_LIMIT, jsonBody } from '../request-limits.js';
import { perClient, type RateLimits } from '../rate-limits.js';
import { sessionUser } from './guard.js';
import type { ClerkAuthProvider, SessionsEnded } from './clerk.js';

// What administrators can do to accounts, to the cooldown and to the canvas: /api/admin
// (docs/api.md, "Administrators"). There are no admin screens yet; the routes are the whole
// feature (FR-13, FR-15, FR-16, FR-17).

// How many accounts a search returns at most
const SEARCH_LIMIT = 20;

// How long a route waits for Clerk (counting or revoking sessions) before it answers without it
const CLERK_TIMEOUT_MS = 5000;

// What the routes need from the database (MifDb implements it)
export interface AdminStore {
  searchUsers(text: string, limit: number): AdminUserRow[];
  getAccount(userId: number): AdminUserRow | undefined;
  blockUser(adminId: number, userId: number, reason: string, now: number): AdminUserRow | undefined;
  unblockUser(adminId: number, userId: number, now: number): AdminUserRow | undefined;
  logEndSessions(adminId: number, userId: number, now: number): boolean;
  getActiveLocks(): CanvasLockRow[];
  lockArea(
    adminId: number,
    area: CanvasArea,
    now: number
  ): { lock: CanvasLockRow; created: boolean };
  unlockArea(adminId: number, lockId: number, now: number): CanvasLockRow | undefined;
}

// Puts an area back the way it was at a moment and updates memory and the open pages
// (canvas-log.ts, areaRestorer)
export type RestoreArea = (
  adminId: number,
  area: CanvasArea,
  moment: RestoreMoment,
  options: RestoreOptions,
  now: number
) => RestoredArea;

// The canvas, for the lock and restore routes
export interface AdminCanvas {
  size: CanvasSize;
  // The color ids of the palette: blankColorId must be one of them
  paletteIds: ReadonlySet<number>;
  // Left out, POST /api/admin/restore does not exist (tests of other routes)
  restore?: RestoreArea;
}

export interface AdminOptions {
  store: AdminStore;
  // The cooldown between pixels, whose length an administrator changes (FR-16)
  cooldown: PixelCooldown;
  // Told when sessions end, so open live connections can be closed
  onSessionsEnded?: (ended: SessionsEnded) => void;
  // Clerk, which keeps the sessions: counted for every account shown, revoked on a block and
  // on sessions/end. Left out, sessions is null and ending them answers 502.
  clerk?: Pick<ClerkAuthProvider, 'countActiveSessions' | 'revokeUserSessions'>;
  // How long to wait for Clerk; CLERK_TIMEOUT_MS when left out
  clerkTimeoutMs?: number;
  // Left out, the lock and restore routes do not exist
  canvas?: AdminCanvas;
  // What the server knows about itself, for GET /api/admin/health; left out, that route does not exist
  health?: () => AdminHealth;
  now?: () => number;
}

type AdminResponse = Response<
  | AdminUserResponse
  | AdminEndSessionsResponse
  | AdminUsersResponse
  | AdminCooldownResponse
  | AdminLocksResponse
  | AdminLockResponse
  | RestoreAreaResponse
  | AdminHealth
  | AuthErrorResponse
>;

function fail(res: AdminResponse, status: number, code: AuthErrorCode, error: string) {
  return res.status(status).json({ success: false, code, error });
}

const publicLock = (row: CanvasLockRow): CanvasLock => ({
  id: row.id,
  area: { x0: row.x0, y0: row.y0, x1: row.x1, y1: row.y1 },
  createdBy: row.created_by,
  createdAt: row.created_at,
});

const onCanvas = (area: CanvasArea, size: CanvasSize) =>
  area.x1 < size.width && area.y1 < size.height;

// Settles as the promise does, or rejects when it takes longer than ms
async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`Clerk did not answer in ${ms} ms`)), ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

// sessions: the active Clerk sessions, null when they are not known
const publicAccount = (row: AdminUserRow, sessions: number | null): AdminUser => ({
  id: row.id,
  email: row.email ?? '',
  role: row.role,
  createdAt: row.created_at,
  verifiedAt: row.verified_at,
  bannedAt: row.banned_at,
  banReason: row.ban_reason,
  deletedAt: row.deleted_at,
  sessions,
});

// Lets a request through only for an administrator. It stands behind requireSession, which
// reads the role from the database on every request: a role taken away stops working at once.
export function requireAdmin(): RequestHandler {
  return (_req, res: Response<AuthErrorResponse>, next) => {
    if (sessionUser(res)?.role === 'admin') return next();
    return res.status(403).json({
      success: false,
      code: 'forbidden',
      error: 'This is for administrators.',
    });
  };
}

export function createAdminRouter(
  {
    store,
    cooldown,
    onSessionsEnded,
    clerk,
    clerkTimeoutMs = CLERK_TIMEOUT_MS,
    canvas,
    health,
    now = Date.now,
  }: AdminOptions,
  limits: Pick<RateLimits, 'adminPerMinute'>
): Router {
  const router = Router();
  router.use(
    perClient({ name: 'RATE_LIMIT_ADMIN_PER_MINUTE', limit: limits.adminPerMinute }),
    jsonBody(FORM_BODY_LIMIT)
  );
  router.use((_req, res, next) => {
    // Answers about accounts must not be kept by a cache
    res.set('Cache-Control', 'no-store');
    next();
  });

  // The account a route acts on, by the id in its path. Answers 404 itself if there is none.
  function target(id: string | undefined, res: AdminResponse): AdminUserRow | undefined {
    const account = id && /^\d{1,15}$/.test(id) ? store.getAccount(Number(id)) : undefined;
    if (!account) fail(res, 404, 'not_found', 'There is no such account.');
    return account;
  }

  // The active Clerk sessions of each account, asked for all at once. Null for an account not
  // linked to Clerk and for one Clerk failed on or did not answer for in time.
  async function countSessions(accounts: AdminUserRow[]): Promise<(number | null)[]> {
    const counted = await Promise.allSettled(
      accounts.map(async (account) => {
        if (!account.clerk_user_id || !clerk?.countActiveSessions) return null;
        return withTimeout(clerk.countActiveSessions(account.clerk_user_id), clerkTimeoutMs);
      })
    );
    const failed = counted.flatMap((result, i) =>
      result.status === 'rejected' ? [{ id: accounts[i]!.id, reason: result.reason }] : []
    );
    if (failed.length > 0) {
      console.error(
        `Could not count the Clerk sessions of user ${failed.map((f) => f.id).join(', ')}:`,
        failed[0]!.reason
      );
    }
    return counted.map((result) => (result.status === 'fulfilled' ? result.value : null));
  }

  // Revokes every Clerk session of an account and then, either way, closes its live
  // connections. Resolves how many sessions were revoked (0 for an account not linked to
  // Clerk), undefined when Clerk failed or did not answer in time.
  async function endSessions(account: AdminUserRow): Promise<number | undefined> {
    try {
      if (!account.clerk_user_id) return 0;
      if (!clerk?.revokeUserSessions) throw new Error('Clerk is not configured');
      return await withTimeout(clerk.revokeUserSessions(account.clerk_user_id), clerkTimeoutMs);
    } catch (error) {
      console.error(`Could not revoke the Clerk sessions of user ${account.id}:`, error);
      return undefined;
    } finally {
      onSessionsEnded?.({ userId: account.id });
    }
  }

  // After the sessions ended: none is left, or the account is not linked to Clerk
  const sessionsAfterEnd = (account: AdminUserRow) => (account.clerk_user_id ? 0 : null);

  // Accounts whose address contains ?query=, at most 20.
  router.get('/users', async (req, res: AdminResponse) => {
    const query = AdminUsersQuerySchema.safeParse(req.query);
    if (!query.success) return fail(res, 400, 'invalid_request', zodErrorMessage(query.error));
    const users = store.searchUsers(query.data.query, SEARCH_LIMIT);
    const sessions = await countSessions(users);
    return res.json({
      success: true,
      users: users.map((user, i) => publicAccount(user, sessions[i] ?? null)),
    });
  });

  // Blocks an account: it cannot sign in from now on, its Clerk sessions are revoked and its
  // live connections closed. The answer waits for Clerk; 502 when Clerk failed, the block is in
  // force all the same.
  router.post('/users/:id/block', async (req, res: AdminResponse) => {
    const body = BlockUserRequestSchema.safeParse(req.body);
    if (!body.success) return fail(res, 400, 'invalid_request', zodErrorMessage(body.error));
    const account = target(req.params.id, res);
    if (!account) return undefined;
    // Also keeps an administrator from locking themselves out
    if (account.role === 'admin') {
      return fail(
        res,
        400,
        'invalid_request',
        'An administrator cannot be blocked: take the address out of ADMIN_EMAILS first.'
      );
    }
    const admin = sessionUser(res)!;
    const blocked = store.blockUser(admin.id, account.id, body.data.reason, now());
    if (!blocked) return fail(res, 404, 'not_found', 'There is no such account.');
    console.log(`Admin ${admin.id} blocked user ${account.id}`);
    const ended = await endSessions(account);
    if (ended === undefined) {
      return fail(
        res,
        502,
        'clerk_unavailable',
        'The account is blocked and cannot sign in, but Clerk did not revoke its sessions: ' +
          `end them with POST /api/admin/users/${account.id}/sessions/end.`
      );
    }
    return res.json({ success: true, user: publicAccount(blocked, sessionsAfterEnd(blocked)) });
  });

  router.post('/users/:id/unblock', async (req, res: AdminResponse) => {
    const account = target(req.params.id, res);
    if (!account) return undefined;
    const admin = sessionUser(res)!;
    const unblocked = store.unblockUser(admin.id, account.id, now());
    if (!unblocked) return fail(res, 404, 'not_found', 'There is no such account.');
    console.log(`Admin ${admin.id} unblocked user ${account.id}`);
    const [sessions] = await countSessions([unblocked]);
    return res.json({ success: true, user: publicAccount(unblocked, sessions ?? null) });
  });

  // Signs every browser of an account out, e.g. when its owner lost a device: revokes its
  // Clerk sessions and closes its live connections. The answer waits for Clerk and says how
  // many sessions were revoked; 502 when Clerk failed (the live connections are closed anyway).
  router.post('/users/:id/sessions/end', async (req, res: AdminResponse) => {
    const account = target(req.params.id, res);
    if (!account) return undefined;
    const admin = sessionUser(res)!;
    if (!store.logEndSessions(admin.id, account.id, now())) {
      return fail(res, 404, 'not_found', 'There is no such account.');
    }
    const ended = await endSessions(account);
    if (ended === undefined) {
      return fail(
        res,
        502,
        'clerk_unavailable',
        'Clerk did not revoke the sessions of the account; its live connections are closed. Try again.'
      );
    }
    console.log(`Admin ${admin.id} ended ${ended} sessions of user ${account.id}`);
    return res.json({
      success: true,
      user: publicAccount(account, sessionsAfterEnd(account)),
      ended,
    });
  });

  const cooldownAnswer = (): AdminCooldownResponse => ({
    success: true,
    cooldownMs: cooldown.lengthMs(),
    defaultCooldownMs: cooldown.defaultMs,
    setByAdmin: cooldown.setByAdmin(),
  });

  // GET /health with the details: memory, event loop, disk, database files, the saves of the
  // canvas and the failed inserts with their messages (docs/api.md, "Health")
  if (health) router.get('/health', (_req, res) => sendHealth(res, 200, health()));

  // The cooldown between two pixels, for everybody but the administrators.
  router.get('/cooldown', (_req, res: AdminResponse) => res.json(cooldownAnswer()));

  // Changes it while the server runs (FR-16); the very next pixel is checked against it. The
  // value is stored, so it outlives a restart; null goes back to PIXEL_COOLDOWN_SECONDS.
  router.post('/cooldown', (req, res: AdminResponse) => {
    const body = SetCooldownRequestSchema.safeParse(req.body);
    if (!body.success) return fail(res, 400, 'invalid_request', zodErrorMessage(body.error));
    const admin = sessionUser(res)!;
    const { cooldownMs } = body.data;
    cooldown.set(admin.id, cooldownMs, now());
    console.log(
      `Admin ${admin.id} set the pixel cooldown to ${cooldownMs === null ? `the default (${cooldown.defaultMs} ms)` : `${cooldownMs} ms`}`
    );
    return res.json(cooldownAnswer());
  });

  if (canvas) addCanvasRoutes(router, store, canvas, now);

  return router;
}

// Locked areas (FR-17) and restoring an area (FR-15)
function addCanvasRoutes(
  router: Router,
  store: AdminStore,
  canvas: AdminCanvas,
  now: () => number
): void {
  const offCanvas = (res: AdminResponse) =>
    fail(
      res,
      400,
      'invalid_request',
      `area: must be on the canvas (${canvas.size.width} x ${canvas.size.height}).`
    );

  // The locks in force, oldest first
  router.get('/locks', (_req, res: AdminResponse) =>
    res.json({ success: true, locks: store.getActiveLocks().map(publicLock) })
  );

  // Locks an area: from the next pixel on, only administrators place there. The same area
  // again answers the lock in force (200), so lifting it once opens the area.
  router.post('/locks', (req, res: AdminResponse) => {
    const body = LockAreaRequestSchema.safeParse(req.body);
    if (!body.success) return fail(res, 400, 'invalid_request', zodErrorMessage(body.error));
    const { area } = body.data;
    if (!onCanvas(area, canvas.size)) return offCanvas(res);
    const admin = sessionUser(res)!;
    const { lock, created } = store.lockArea(admin.id, area, now());
    if (created) console.log(`Admin ${admin.id} locked area ${lock.id}: ${JSON.stringify(area)}`);
    return res.status(created ? 201 : 200).json({ success: true, lock: publicLock(lock) });
  });

  // Lifts a lock; 404 when there is none with that id in force
  router.delete('/locks/:id', (req, res: AdminResponse) => {
    const id = req.params.id;
    const admin = sessionUser(res)!;
    const lock = /^\d{1,15}$/.test(id) ? store.unlockArea(admin.id, Number(id), now()) : undefined;
    if (!lock) return fail(res, 404, 'not_found', 'There is no such lock in force.');
    console.log(`Admin ${admin.id} unlocked area ${lock.id}`);
    return res.json({ success: true, lock: publicLock(lock) });
  });

  const restore = canvas.restore;
  if (!restore) return;

  // Puts an area back the way it was at a moment: the changed cells become new pixels of this
  // administrator, which every open page gets at once
  router.post('/restore', (req, res: AdminResponse) => {
    const body = RestoreAreaRequestSchema.safeParse(req.body);
    if (!body.success) return fail(res, 400, 'invalid_request', zodErrorMessage(body.error));
    const { area, eventId, at, blankColorId = null, dryRun = false } = body.data;
    if (!onCanvas(area, canvas.size)) return offCanvas(res);
    if (blankColorId !== null && !canvas.paletteIds.has(blankColorId)) {
      return fail(res, 400, 'invalid_request', 'blankColorId: color not in palette');
    }
    const admin = sessionUser(res)!;
    // The schema lets exactly one of the two through
    const moment: RestoreMoment = eventId === undefined ? { at: at! } : { eventId };
    let restored: RestoredArea;
    try {
      restored = restore(admin.id, area, moment, { blankColorId, dryRun }, now());
    } catch (error) {
      if (error instanceof MomentOutOfRangeError) {
        return fail(
          res,
          400,
          'invalid_request',
          error.firstAt === null
            ? 'at: the canvas has no pixels yet.'
            : error.at > error.now
              ? `at: ${error.at} is after the server's time (${error.now}); times are Unix milliseconds.`
              : `at: ${error.at} is before the first pixel (${error.firstAt}); times are Unix milliseconds, and eventId 0 is the empty canvas.`
        );
      }
      if (error instanceof UnknownEventError) {
        return fail(
          res,
          400,
          'invalid_request',
          `eventId: there is no event ${error.eventId}, the last one is ${error.lastEventId}.`
        );
      }
      throw error;
    }
    const { events, toEventId, toEventAt, changedBy, changes, blankCells } = restored;
    if (!dryRun) {
      console.log(
        `Admin ${admin.id} restored area ${JSON.stringify(area)} to event ${toEventId}: ${events.length} cells changed`
      );
    }
    return res.json({
      success: true,
      dryRun,
      toEventId,
      toEventAt,
      changedBy,
      changes,
      written: events.length,
      firstEventId: events[0]?.id ?? null,
      lastEventId: events[events.length - 1]?.id ?? null,
      blankCells,
    });
  });
}
