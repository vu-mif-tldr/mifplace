import type { IncomingMessage } from 'node:http';
import { Router, type Request, type RequestHandler, type Response } from 'express';
import {
  clerkClient,
  clerkMiddleware,
  createClerkClient,
  getAuth,
  type ClerkClient,
  type ClerkMiddlewareOptions,
} from '@clerk/express';
import type { UserRow } from '@mifplace/db';
import {
  hasSubaddress,
  isAllowedEmail,
  type AuthErrorCode,
  type AuthErrorResponse,
  type AuthUserResponse,
  type UserRole,
} from '@mifplace/shared';
import type { CooldownStore } from '../cooldown.js';
import { limiter, perClient, type RateLimits } from '../rate-limits.js';
import type { AdminStore } from './admin.js';
import type { ClerkDeletionStore, ClerkUserDirectory } from './clerk-deleted.js';

// Clerk authentication: Express middleware, local user provisioning, WebSocket upgrade
// verification, and GET /api/auth/me.

// Which sessions just ended, for whoever holds something open for them (the live connections):
// every session of a user, optionally but one, or one session by its Clerk session id.
export type SessionsEnded = { userId: number; exceptSession?: string } | { session: string };

// The signed-in user of a request, mapped to their local SQLite users.id.
export interface SessionUser {
  id: number;
  clerkUserId: string;
  email: string;
  role: UserRole;
  // Identifies the Clerk session of this request, for live connection ownership; null when the
  // request came with an API key, which has no session
  sessionId: string | null;
}

// Verified Clerk identity extracted from a request JWT/cookie, or from a Clerk API key
// (Authorization: Bearer ak_...), before local user resolution. sessionId is null for an API
// key: those are for administrators only (resolveSessionUser).
export interface ClerkIdentity {
  userId: string;
  sessionId: string | null;
}

// What Clerk auth needs from the database (MifDb implements it).
export interface AuthStore {
  findUserByClerkId(clerkUserId: string): UserRow | undefined;
  upsertClerkUser(clerkUserId: string, email: string, now?: number): UserRow;
  syncAdmins(emails: readonly string[]): { promoted: number; demoted: number };
}

// Abstraction over @clerk/express so production uses real Clerk JWT/API verification while
// unit and integration tests can inject deterministic offline identities.
export interface ClerkAuthProvider extends Partial<ClerkUserDirectory> {
  middleware: RequestHandler;
  getIdentity(req: Request): ClerkIdentity | undefined;
  // Returns all verified email addresses (lower-cased) for a Clerk user, primary first.
  getVerifiedEmails(clerkUserId: string): Promise<string[]>;
  authenticateUpgrade?(req: IncomingMessage): Promise<ClerkIdentity | undefined>;
  // How many active sessions (signed-in browsers) a Clerk user has. Rejects when Clerk fails.
  countActiveSessions?(clerkUserId: string): Promise<number>;
  // Revokes every active session of a Clerk user and returns how many were revoked. Rejects
  // when Clerk fails; some sessions may be revoked by then, and a repeat revokes the rest.
  revokeUserSessions?(clerkUserId: string): Promise<number>;
}

export interface AuthOptions {
  // The database, for user provisioning, admin routes, pixel cooldowns and accounts deleted in
  // Clerk (MifDb is all).
  store: AuthStore & AdminStore & CooldownStore & ClerkDeletionStore;
  // Allowed email domains (empty array means any domain is allowed).
  emailDomains: string[];
  // Origins allowed besides the page's own host (WS_ALLOWED_ORIGINS).
  allowedOrigins?: string[];
  // Told when sessions end (admin block / end sessions), so open live connections close.
  onSessionsEnded?: (ended: SessionsEnded) => void;
  // Addresses of administrators (ADMIN_EMAILS).
  adminEmails?: string[];
  // Public Clerk Publishable Key (pk_...) exposed to the SPA via GET /api/auth/config so a
  // single Docker image works with any Clerk instance, set at runtime in app.env.
  publishableKey?: string;
  // CLERK_WEBHOOK_SIGNING_SECRET: with it POST /api/webhooks/clerk exists and marks deleted the
  // account of a user deleted in Clerk (clerk-deleted.ts). Left out, that route does not exist.
  webhookSigningSecret?: string;
  // Clerk provider; defaults to the real @clerk/express provider.
  clerk?: ClerkAuthProvider;
  // How long the admin routes wait for the Clerk Backend API (counting and revoking sessions);
  // 5 s when left out.
  clerkTimeoutMs?: number;
  // Optional direct authenticator shortcut for unit tests without a DB or Clerk provider.
  authenticate?: (req: Request) => SessionUser | undefined | Promise<SessionUser | undefined>;
  now?: () => number;
}

export type AuthResolution =
  | { ok: true; user: SessionUser }
  | { ok: false; status: 401 | 403; code: AuthErrorCode; error: string };

export interface ClerkProviderOptions extends ClerkMiddlewareOptions {
  client?: ClerkClient;
}

function verifiedEmailsOf(user: {
  primaryEmailAddress?: {
    emailAddress: string;
    verification?: { status?: string | null } | null;
  } | null;
  emailAddresses: Array<{
    emailAddress: string;
    verification?: { status?: string | null } | null;
  }>;
}): string[] {
  const emails: string[] = [];
  const seen = new Set<string>();
  const add = (
    entry:
      { emailAddress: string; verification?: { status?: string | null } | null } | null | undefined
  ) => {
    if (!entry || entry.verification?.status !== 'verified') return;
    const normalized = entry.emailAddress.trim().toLowerCase();
    if (!normalized || seen.has(normalized)) return;
    seen.add(normalized);
    emails.push(normalized);
  };
  add(user.primaryEmailAddress);
  for (const entry of user.emailAddresses) add(entry);
  return emails;
}

// Builds a standard Web Fetch Request from a Node HTTP upgrade IncomingMessage so
// clerkClient.authenticateRequest can verify both __session cookies and Bearer tokens.
function upgradeToWebRequest(req: IncomingMessage): globalThis.Request {
  const host = req.headers.host ?? 'localhost';
  const url = new URL(req.url ?? '/', `http://${host}`);
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (Array.isArray(value)) {
      for (const entry of value) headers.append(key, entry);
    } else if (value !== undefined) {
      headers.set(key, value);
    }
  }
  return new Request(url, { method: req.method ?? 'GET', headers });
}

// Sessions asked for at once when revoking them all (Clerk allows up to 500)
const SESSION_PAGE = 100;

// Production Clerk provider backed by @clerk/express.
export function createClerkProvider(
  options: ClerkProviderOptions = {}
): ClerkAuthProvider & ClerkUserDirectory {
  const client =
    options.client ??
    (options.publishableKey || options.secretKey
      ? createClerkClient({
          publishableKey: options.publishableKey,
          secretKey: options.secretKey,
        })
      : clerkClient);

  const middleware = clerkMiddleware({ ...options, clerkClient: client });

  return {
    middleware,

    getIdentity(req) {
      const auth = getAuth(req, { acceptsToken: ['session_token', 'api_key'] });
      // No userId: signed out, or the API key of an organization, which is nobody here
      if (!auth.isAuthenticated || !auth.userId) return undefined;
      if (auth.tokenType === 'api_key') return { userId: auth.userId, sessionId: null };
      return auth.sessionId ? { userId: auth.userId, sessionId: auth.sessionId } : undefined;
    },

    async getVerifiedEmails(clerkUserId) {
      const user = await client.users.getUser(clerkUserId);
      return verifiedEmailsOf(user);
    },

    // Sessions only: authenticateRequest refuses an API key unless told to accept it
    async authenticateUpgrade(req) {
      const state = await client.authenticateRequest(upgradeToWebRequest(req), {
        authorizedParties: options.authorizedParties,
      });
      if (!state.isAuthenticated) return undefined;
      const auth = state.toAuth();
      return auth.userId && auth.sessionId
        ? { userId: auth.userId, sessionId: auth.sessionId }
        : undefined;
    },

    async listedUserIds(clerkUserIds) {
      if (clerkUserIds.length === 0) return new Set();
      // Without the count Clerk would make a second, slower query for every batch
      const { data } = await client.users.getUserListWithoutCount({
        userId: [...clerkUserIds],
        limit: clerkUserIds.length,
      });
      return new Set(data.map((user) => user.id));
    },

    async userExists(clerkUserId) {
      try {
        await client.users.getUser(clerkUserId);
        return true;
      } catch (error) {
        // Any other error (network, 401, 429) is not an answer: it stops the check
        if ((error as { status?: unknown }).status === 404) return false;
        throw error;
      }
    },

    async countActiveSessions(clerkUserId) {
      const list = await client.sessions.getSessionList({
        userId: clerkUserId,
        status: 'active',
        limit: 1,
      });
      return list.totalCount;
    },

    async revokeUserSessions(clerkUserId) {
      // All the ids first: revoking while paging would shift the pages
      const ids: string[] = [];
      for (;;) {
        const page = await client.sessions.getSessionList({
          userId: clerkUserId,
          status: 'active',
          limit: SESSION_PAGE,
          offset: ids.length,
        });
        ids.push(...page.data.map((session) => session.id));
        if (page.data.length < SESSION_PAGE || ids.length >= page.totalCount) break;
      }
      await Promise.all(ids.map((id) => client.sessions.revokeSession(id)));
      return ids.length;
    },
  };
}

function isEligibleEmail(email: string, emailDomains: readonly string[]): boolean {
  if (emailDomains.length === 0) return true;
  return isAllowedEmail(email, emailDomains) && !hasSubaddress(email);
}

// Resolves a verified Clerk identity into a local SQLite user row, provisioning on first
// sign-in (or upgrading a pre-restriction row once a verified VU email is attached) and
// enforcing verified email domain, admin role, ban status, and API keys for administrators only.
export async function resolveSessionUser(
  identity: ClerkIdentity,
  {
    store,
    emailDomains,
    adminEmails = [],
    clerk,
    now = Date.now,
  }: Pick<AuthOptions, 'store' | 'emailDomains' | 'adminEmails' | 'clerk' | 'now'>
): Promise<AuthResolution> {
  let row = store.findUserByClerkId(identity.userId);
  if (row && row.banned_at !== null) {
    return { ok: false, status: 403, code: 'banned', error: 'This account is blocked.' };
  }

  // A deleted account (migration 015) goes through upsertClerkUser too, which makes it active
  // again: the person signed in, so their Clerk account exists.
  if (
    !row ||
    row.deleted_at !== null ||
    row.email === null ||
    !isEligibleEmail(row.email, emailDomains)
  ) {
    const emails = (await clerk?.getVerifiedEmails(identity.userId)) ?? [];
    if (emails.length === 0) {
      return {
        ok: false,
        status: 403,
        code: 'email_not_verified',
        error: 'A verified email address is required.',
      };
    }
    const eligible = emails.find((email) => isEligibleEmail(email, emailDomains));
    if (!eligible) {
      return {
        ok: false,
        status: 403,
        code: 'email_not_allowed',
        error: `A verified ${emailDomains.join(', ')} email address (without "+") is required.`,
      };
    }
    row = store.upsertClerkUser(identity.userId, eligible, now());
    if (row.email !== null && adminEmails.includes(row.email)) {
      store.syncAdmins(adminEmails);
      row = store.findUserByClerkId(identity.userId) ?? row;
    }
  }

  if (row.email === null) {
    return { ok: false, status: 401, code: 'unauthenticated', error: 'Not signed in.' };
  }
  if (row.banned_at !== null) {
    return { ok: false, status: 403, code: 'banned', error: 'This account is blocked.' };
  }
  // The role is read on every request, so a key stops working with the role of its owner
  if (identity.sessionId === null && row.role !== 'admin') {
    return {
      ok: false,
      status: 403,
      code: 'forbidden',
      error: 'API keys are for administrators.',
    };
  }
  return {
    ok: true,
    user: {
      id: row.id,
      clerkUserId: identity.userId,
      email: row.email,
      role: row.role,
      sessionId: identity.sessionId,
    },
  };
}

// Resolves the authenticated SessionUser for an Express request.
export async function authenticateExpressRequest(
  req: Request,
  options: AuthOptions
): Promise<AuthResolution> {
  if (options.authenticate) {
    const user = await options.authenticate(req);
    if (!user) {
      return { ok: false, status: 401, code: 'unauthenticated', error: 'Not signed in.' };
    }
    return { ok: true, user };
  }
  const identity = options.clerk?.getIdentity(req);
  if (!identity) {
    return { ok: false, status: 401, code: 'unauthenticated', error: 'Not signed in.' };
  }
  return resolveSessionUser(identity, options);
}

// The Clerk user id of a verified session of the request, without looking up the local user:
// what the limits per user count before the session check (identify(), guard.ts).
export async function requestIdentity(
  req: Request,
  options: Pick<AuthOptions, 'authenticate' | 'clerk'>
): Promise<string | undefined> {
  if (options.authenticate) return (await options.authenticate(req))?.clerkUserId;
  return options.clerk?.getIdentity(req)?.userId;
}

// Public auth endpoint: GET /api/auth/me lets the frontend inspect the resolved local account
// (email, role) and surfaces domain/ban errors cleanly.
export function createAuthRouter(
  options: AuthOptions,
  limits: Pick<RateLimits, 'authPerMinute' | 'authPerUserPerMinute'>
): Router {
  const router = Router();
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  router.get(
    '/config',
    limiter('RATE_LIMIT_AUTH_PER_MINUTE', limits.authPerMinute),
    (_req, res) => {
      if (!options.publishableKey) {
        return res.status(503).json({
          success: false,
          code: 'internal',
          error: 'Clerk publishable key is not configured.',
        });
      }
      return res.json({ success: true, publishableKey: options.publishableKey });
    }
  );

  // /config is asked before the page signs in, so only per IP; /me per user once signed in
  router.get(
    '/me',
    perClient(
      { name: 'RATE_LIMIT_AUTH_PER_MINUTE', limit: limits.authPerMinute },
      { name: 'RATE_LIMIT_AUTH_PER_USER_PER_MINUTE', limit: limits.authPerUserPerMinute }
    ),
    async (req: Request, res: Response<AuthUserResponse | AuthErrorResponse>) => {
      try {
        const result = await authenticateExpressRequest(req, options);
        if (!result.ok) {
          return res
            .status(result.status)
            .json({ success: false, code: result.code, error: result.error });
        }
        return res.json({
          success: true,
          user: { email: result.user.email, role: result.user.role },
        });
      } catch (error) {
        console.error('GET /api/auth/me failed:', error);
        return res
          .status(500)
          .json({ success: false, code: 'internal', error: 'Internal server error' });
      }
    }
  );

  return router;
}
