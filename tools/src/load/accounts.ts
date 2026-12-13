// The accounts of the load test: who a request is, without Clerk.
//
// Clerk cannot sign in 2000 people for a test, and its development instance limits how often
// it is asked. So the load server (server.ts) gets this provider instead: a request with
// `Authorization: Bearer load-17` is the Clerk user `load_17` with the verified address
// `load-17@vu.lt`. Everything after the identity is the real code of the backend: the local
// user row (resolveSessionUser), the ban check, the cooldown, the limits per user. Not
// measured is what Clerk's middleware costs in production: verifying the JWT of the session
// with a cached key, a fraction of a millisecond per request (docs/load-test.md).
//
// Only for the load server: anyone who can reach it is whoever they say.
import type { IncomingMessage } from 'node:http';
import type { BootOptions } from 'backend/boot';

export type LoadClerk = NonNullable<BootOptions['clerk']>;

// The domain the backend allows by default (ALLOWED_EMAIL_DOMAINS)
const DOMAIN = 'vu.lt';

const TOKEN = /^Bearer load-(\d{1,9})$/;

// The token of user n, as the k6 scripts send it
export function loadToken(n: number): string {
  return `load-${n}`;
}

export function clerkIdOf(n: number): string {
  return `load_${n}`;
}

export function emailOf(n: number): string {
  return `load-${n}@${DOMAIN}`;
}

// The user number of an Authorization header, undefined without a load-test token
export function userOfHeader(header: string | string[] | undefined): number | undefined {
  if (typeof header !== 'string') return undefined;
  const match = TOKEN.exec(header);
  return match ? Number(match[1]) : undefined;
}

function identityOf(header: string | string[] | undefined) {
  const n = userOfHeader(header);
  if (n === undefined) return undefined;
  // One session per user: a user's tabs share it, which the backend does not care about
  return { userId: clerkIdOf(n), sessionId: `load_sess_${n}` };
}

export function loadClerk(): LoadClerk {
  return {
    middleware: (_req, _res, next) => next(),
    getIdentity: (req) => identityOf(req.headers.authorization),
    async authenticateUpgrade(req: IncomingMessage) {
      return identityOf(req.headers.authorization);
    },
    async getVerifiedEmails(clerkUserId) {
      const n = /^load_(\d+)$/.exec(clerkUserId)?.[1];
      return n === undefined ? [] : [emailOf(Number(n))];
    },
    // The check at start finds no account deleted
    async listedUserIds(clerkUserIds) {
      return new Set(clerkUserIds);
    },
    async userExists() {
      return true;
    },
  };
}
