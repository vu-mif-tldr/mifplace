import express, { type Request, type RequestHandler, type Response } from 'express';
import { verifyWebhook, type WebhookEvent } from '@clerk/express/webhooks';
import type { UserRow } from '@mifplace/db';
import type { ErrorResponse } from '@mifplace/shared';
import { limiter, type RateLimits } from '../rate-limits.js';
import { clientOf, rejections, requestPath } from '../rejections.js';
import { WEBHOOK_BODY_LIMIT } from '../request-limits.js';
import type { SessionsEnded } from './clerk.js';

// A person who deletes their account in Clerk must not stay an active account here. The news
// reaches the server two ways, and both mark the local account deleted with the same code:
//
// - POST /api/webhooks/clerk: Clerk calls it when a user is deleted (event user.deleted),
//   signed with the secret of the endpoint in the Clerk Dashboard.
// - At start the server asks Clerk which of its linked users still exist. That catches the
//   deletions whose webhook never arrived: the server was down, the endpoint was not set up yet,
//   Clerk gave up retrying.
//
// Nothing is erased (MifDb.markAccountDeleted, migration 015): the row keeps its address, its
// Clerk id, its role and a block, and gets deleted_at. The pixels keep their author. Signing up
// again in Clerk with the same address brings the person back to this account, block included.

// What this needs from the database (MifDb implements it).
export interface ClerkDeletionStore {
  findUserByClerkId(clerkUserId: string): UserRow | undefined;
  listClerkUsers(): Array<{ id: number; clerk_user_id: string }>;
  markAccountDeleted(userId: number, now?: number): boolean;
}

// What the check at start needs from Clerk (createClerkProvider implements it, tests fake it).
export interface ClerkUserDirectory {
  // Which of these Clerk user ids (at most CLERK_LOOKUP_BATCH) Clerk lists. The list is
  // eventually consistent, so a user created moments ago can be missing from it.
  listedUserIds(clerkUserIds: readonly string[]): Promise<Set<string>>;
  // Whether this one user exists, read directly (consistent): false only for a 404.
  userExists(clerkUserId: string): Promise<boolean>;
}

// How many users one list request asks for: the Backend API takes up to 100 ids per filter.
export const CLERK_LOOKUP_BATCH = 100;

// Marks the local account of a user deleted in Clerk and closes its live connections, like a
// block does. Returns the local user id, or undefined when no account here is linked to that
// Clerk user or it is marked already (a repeated event changes nothing).
export function markClerkUserDeleted(
  store: ClerkDeletionStore,
  clerkUserId: string,
  onSessionsEnded?: (ended: SessionsEnded) => void,
  now: number = Date.now()
): number | undefined {
  const row = store.findUserByClerkId(clerkUserId);
  if (!row || !store.markAccountDeleted(row.id, now)) return undefined;
  onSessionsEnded?.({ userId: row.id });
  return row.id;
}

export interface ClerkWebhookOptions {
  // CLERK_WEBHOOK_SIGNING_SECRET (whsec_...), from the endpoint in the Clerk Dashboard
  signingSecret: string;
  store: ClerkDeletionStore;
  onSessionsEnded?: (ended: SessionsEnded) => void;
  now?: () => number;
}

// POST /api/webhooks/clerk. app.ts mounts it before the Clerk middleware and the session check:
// Clerk's servers have no session, the signature is what proves the request is Clerk's.
// The handlers in order, for app.post().
export function clerkWebhookHandlers(
  { signingSecret, store, onSessionsEnded, now = Date.now }: ClerkWebhookOptions,
  limits: Pick<RateLimits, 'webhookPerMinute'>
): RequestHandler[] {
  return [
    limiter('RATE_LIMIT_WEBHOOK_PER_MINUTE', limits.webhookPerMinute),
    // The signature covers the bytes Clerk sent, so the body stays a Buffer: express.json() and
    // JSON.stringify again would not give the same bytes, and the signature would not match.
    // verifyWebhook reads a Buffer as it is.
    express.raw({ type: 'application/json', limit: WEBHOOK_BODY_LIMIT }),
    async (req: Request, res: Response<{ success: true } | ErrorResponse>) => {
      let event: WebhookEvent;
      try {
        // Also refuses an event older than 5 minutes, so a recorded request cannot be replayed
        // later
        event = await verifyWebhook(req, { signingSecret });
      } catch {
        // A wrong secret in app.env shows up here, once a minute per address
        rejections.log(400, req.method, requestPath(req), 'webhook signature', clientOf(req, res));
        return res.status(400).json({ success: false, error: 'Invalid webhook signature' });
      }
      // Any other event (ticked in the Clerk Dashboard by mistake) is answered too: an error
      // would only make Clerk retry it for days.
      if (event.type !== 'user.deleted') return res.json({ success: true });

      const clerkUserId = event.data.id;
      if (!clerkUserId) {
        return res.status(400).json({ success: false, error: 'user.deleted without a user id' });
      }
      // A database error throws: the 500 makes Clerk send the event again later
      const userId = markClerkUserDeleted(store, clerkUserId, onSessionsEnded, now());
      // The local id only, never the address (it is gone anyway) or the Clerk id
      console.log(
        userId === undefined
          ? 'Clerk webhook: user.deleted for a user without an account here (or marked already), nothing to do'
          : `Clerk webhook: user ${userId} was deleted in Clerk, the account is marked deleted`
      );
      return res.json({ success: true });
    },
  ];
}

// One line about a failed request. An error of the Backend API (ClerkAPIResponseError) has an
// empty message: what went wrong is in its status and its errors, e.g. "401 clerk_key_invalid".
function describeError(error: unknown): string {
  const { status, errors, message } = (error ?? {}) as {
    status?: unknown;
    errors?: Array<{ code?: unknown }>;
    message?: unknown;
  };
  const codes = Array.isArray(errors) ? errors.map((e) => e?.code).filter(Boolean) : [];
  const parts = [
    typeof status === 'number' ? String(status) : '',
    codes.join(', '),
    typeof message === 'string' ? message : String(error),
  ];
  return parts.filter(Boolean).join(' ').replace(/\s+/g, ' ') || 'unknown error';
}

export interface ClerkCheckOptions {
  store: ClerkDeletionStore;
  clerk: ClerkUserDirectory;
  onSessionsEnded?: (ended: SessionsEnded) => void;
  batchSize?: number;
  log?: (line: string) => void;
}

// The check at start: every local account linked to a Clerk user Clerk no longer has is marked
// deleted (accounts marked already are not asked about again).
// Never throws: if Clerk cannot be asked, one line goes to the log, nothing changes, and the
// next start tries again. Returns the marked user ids, undefined when the check did not run.
export async function forgetUsersDeletedInClerk({
  store,
  clerk,
  onSessionsEnded,
  batchSize = CLERK_LOOKUP_BATCH,
  log = (line) => console.log('%s', line),
}: ClerkCheckOptions): Promise<number[] | undefined> {
  const linked = store.listClerkUsers();
  if (linked.length === 0) {
    log('Clerk accounts: none stored here, nothing to check');
    return [];
  }

  let gone: Array<{ id: number; clerk_user_id: string }>;
  try {
    // A few large requests instead of one per user
    const unlisted: typeof linked = [];
    for (let i = 0; i < linked.length; i += batchSize) {
      const batch = linked.slice(i, i + batchSize);
      const listed = await clerk.listedUserIds(batch.map((user) => user.clerk_user_id));
      unlisted.push(...batch.filter((user) => !listed.has(user.clerk_user_id)));
    }
    // The list may not show a user created moments ago yet, so every user missing from it is
    // asked about on its own: only a 404 counts as deleted
    gone = [];
    for (const user of unlisted) {
      if (!(await clerk.userExists(user.clerk_user_id))) gone.push(user);
    }
  } catch (error) {
    log(`Clerk accounts: not checked, Clerk did not answer (${describeError(error)})`);
    return undefined;
  }

  // Not a single one found: far more likely the keys of another Clerk instance (development
  // keys with the production database) than everybody deleting their account. Marking every
  // account deleted would be wrong for all of them, so nothing is touched.
  if (gone.length === linked.length) {
    log(
      `Clerk accounts: none of the ${linked.length} stored here exist in Clerk, nothing changed. ` +
        'Is CLERK_SECRET_KEY from another Clerk instance?'
    );
    return undefined;
  }

  const marked: number[] = [];
  try {
    for (const user of gone) {
      const id = markClerkUserDeleted(store, user.clerk_user_id, onSessionsEnded);
      if (id !== undefined) marked.push(id);
    }
  } catch (error) {
    // The database failed, or was closed by a shutdown meanwhile; the rest waits for the next start
    log(`Clerk accounts: stopped after marking ${marked.length} (${describeError(error)})`);
    return marked;
  }
  log(
    marked.length === 0
      ? `Clerk accounts: ${linked.length} checked, none deleted in Clerk`
      : `Clerk accounts: ${linked.length} checked, ${marked.length} deleted in Clerk and marked deleted here (users ${marked.join(', ')})`
  );
  return marked;
}
