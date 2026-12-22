import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import Database from 'better-sqlite3';
import { MIGRATIONS_DIR, MifDb, loadMigrations, migrate } from '@mifplace/db';
import type { Request } from 'express';
import { resolveSessionUser, type ClerkAuthProvider, type ClerkIdentity } from './clerk.js';

// Fake Clerk provider for offline unit & integration tests:
// maps Bearer tokens ("Bearer <token>") or Cookie ("__session=<token>") to Clerk users & sessions.
export interface FakeClerk extends ClerkAuthProvider {
  // Creates (or reuses) a Clerk user for `email` and returns an active session token.
  signIn(email: string, clerkUserId?: string): string;
  // Creates an API key for a Clerk user and returns its secret (no session).
  createApiKey(clerkUserId: string): string;
  // Adds another verified email address to an existing Clerk user (e.g., attaching a VU email
  // after signing up with a personal social account).
  addVerifiedEmail(clerkUserId: string, email: string): void;
  // Clears verified emails for a Clerk user (to test missing verification).
  clearEmails(clerkUserId: string): void;
  // Revokes a single session token.
  signOut(token: string): void;
  // Revokes all session tokens for a Clerk user.
  revokeAll(clerkUserId: string): void;
  // Looks up the Clerk user id for an email.
  clerkIdOf(email: string): string | undefined;
  // Makes the Backend API calls (counting and revoking sessions) fail with an error, or never
  // answer; false makes them work again.
  breakApi(how: 'error' | 'hang' | false): void;
  // Backend API calls (counting and revoking sessions) made so far
  apiCalls: number;
}

export function createFakeClerk(): FakeClerk {
  let nextUser = 1;
  let nextSession = 1;
  let nextKey = 1;
  const emailsByUser = new Map<string, string[]>();
  const userByEmail = new Map<string, string>();
  const sessions = new Map<string, ClerkIdentity>();
  const apiKeys = new Map<string, ClerkIdentity>();
  let broken: 'error' | 'hang' | false = false;

  // A Backend API call: fails or hangs while the API is broken
  function api<T>(answer: () => T): Promise<T> {
    fake.apiCalls++;
    if (broken === 'hang') return new Promise<T>(() => {});
    if (broken === 'error') return Promise.reject(new Error('Clerk API is down'));
    return Promise.resolve(answer());
  }

  function tokenFrom(req: Request): string | undefined {
    const auth = req.headers.authorization;
    if (auth?.startsWith('Bearer ')) return auth.slice('Bearer '.length).trim();
    const cookie = req.headers.cookie;
    if (!cookie) return undefined;
    for (const part of cookie.split(';')) {
      const eq = part.indexOf('=');
      if (eq > 0 && part.slice(0, eq).trim() === '__session') {
        return part.slice(eq + 1).trim();
      }
    }
    return undefined;
  }

  const fake: FakeClerk = {
    apiCalls: 0,

    middleware(_req, _res, next) {
      next();
    },

    getIdentity(req) {
      const token = tokenFrom(req);
      return token ? (sessions.get(token) ?? apiKeys.get(token)) : undefined;
    },

    async getVerifiedEmails(clerkUserId) {
      return [...(emailsByUser.get(clerkUserId) ?? [])];
    },

    countActiveSessions(clerkUserId) {
      return api(() => [...sessions.values()].filter((id) => id.userId === clerkUserId).length);
    },

    revokeUserSessions(clerkUserId) {
      return api(() => {
        let revoked = 0;
        for (const [token, id] of sessions) {
          if (id.userId === clerkUserId && sessions.delete(token)) revoked++;
        }
        return revoked;
      });
    },

    signIn(email, customClerkId) {
      const normalized = email.trim().toLowerCase();
      let userId = customClerkId ?? userByEmail.get(normalized);
      if (!userId) {
        userId = `user_test_${nextUser++}`;
        userByEmail.set(normalized, userId);
      }
      const list = emailsByUser.get(userId) ?? [];
      if (!list.includes(normalized)) list.push(normalized);
      emailsByUser.set(userId, list);
      const sessionId = `sess_test_${nextSession++}`;
      const token = `tok_${sessionId}`;
      sessions.set(token, { userId, sessionId });
      return token;
    },

    createApiKey(clerkUserId) {
      const secret = `ak_test_${nextKey++}`;
      apiKeys.set(secret, { userId: clerkUserId, sessionId: null });
      return secret;
    },

    addVerifiedEmail(clerkUserId, email) {
      const normalized = email.trim().toLowerCase();
      const list = emailsByUser.get(clerkUserId) ?? [];
      if (!list.includes(normalized)) list.push(normalized);
      emailsByUser.set(clerkUserId, list);
      userByEmail.set(normalized, clerkUserId);
    },

    clearEmails(clerkUserId) {
      emailsByUser.set(clerkUserId, []);
    },

    signOut(token) {
      sessions.delete(token);
    },

    revokeAll(clerkUserId) {
      for (const [token, id] of sessions) {
        if (id.userId === clerkUserId) sessions.delete(token);
      }
    },

    clerkIdOf(email) {
      return userByEmail.get(email.trim().toLowerCase());
    },

    breakApi(how) {
      broken = how;
    },
  };
  return fake;
}

describe('resolveSessionUser', () => {
  function setup() {
    const raw = new Database(':memory:');
    raw.pragma('foreign_keys = ON');
    migrate(raw, loadMigrations(MIGRATIONS_DIR));
    const store = new MifDb(raw);
    const clerk = createFakeClerk();
    return { raw, store, clerk };
  }

  it('provisions a local user on first Clerk request and grants admin from ADMIN_EMAILS', async () => {
    const { store, clerk } = setup();
    clerk.signIn('admin@mif.vu.lt', 'user_admin');
    const result = await resolveSessionUser(
      { userId: 'user_admin', sessionId: 'sess_1' },
      { store, emailDomains: ['vu.lt'], adminEmails: ['admin@mif.vu.lt'], clerk, now: () => 1000 }
    );
    assert.equal(result.ok, true);
    assert.equal(result.user.email, 'admin@mif.vu.lt');
    assert.equal(result.user.role, 'admin');
    assert.equal(result.user.clerkUserId, 'user_admin');
    assert.equal(store.findUserByClerkId('user_admin')?.id, result.user.id);
    store.close();
  });

  it('requires a verified @vu.lt or @*.vu.lt email without "+" and unlocks once attached', async () => {
    const { store, clerk } = setup();
    // Signed up via GitHub/Google with a personal email: blocked before verifying a VU email
    clerk.signIn('outsider@gmail.com', 'user_social');
    const outside = await resolveSessionUser(
      { userId: 'user_social', sessionId: 'sess_1' },
      { store, emailDomains: ['vu.lt'], clerk }
    );
    assert.equal(outside.ok, false);
    assert.equal(outside.status, 403);
    assert.equal(outside.code, 'email_not_allowed');

    // Adding a verified VU subdomain email unlocks access and stores the VU email locally
    clerk.addVerifiedEmail('user_social', 'jonas.jonaitis@mif.stud.vu.lt');
    const unlocked = await resolveSessionUser(
      { userId: 'user_social', sessionId: 'sess_1' },
      { store, emailDomains: ['vu.lt'], clerk }
    );
    assert.equal(unlocked.ok, true);
    assert.equal(unlocked.user.email, 'jonas.jonaitis@mif.stud.vu.lt');

    // Root @vu.lt domain is also accepted
    clerk.signIn('rector@vu.lt', 'user_root');
    const rootDomain = await resolveSessionUser(
      { userId: 'user_root', sessionId: 'sess_2' },
      { store, emailDomains: ['vu.lt'], clerk }
    );
    assert.equal(rootDomain.ok, true);
    assert.equal(rootDomain.user.email, 'rector@vu.lt');

    // Subaddress with "+" is rejected
    clerk.signIn('jonas+alt@mif.stud.vu.lt', 'user_plus');
    const plus = await resolveSessionUser(
      { userId: 'user_plus', sessionId: 'sess_3' },
      { store, emailDomains: ['vu.lt'], clerk }
    );
    assert.equal(plus.ok, false);
    assert.equal(plus.status, 403);
    assert.equal(plus.code, 'email_not_allowed');

    // Missing verified email returns email_not_verified
    clerk.signIn('noemail@vu.lt', 'user_unverified');
    clerk.clearEmails('user_unverified');
    const unverified = await resolveSessionUser(
      { userId: 'user_unverified', sessionId: 'sess_4' },
      { store, emailDomains: ['vu.lt'], clerk }
    );
    assert.equal(unverified.ok, false);
    assert.equal(unverified.status, 403);
    assert.equal(unverified.code, 'email_not_verified');

    store.close();
  });

  it('re-checks an existing local user whose email is not allowed and upgrades once VU email is verified', async () => {
    const { store, clerk } = setup();
    // Simulate a pre-restriction row saved with a personal email
    const existing = store.upsertClerkUser('user_legacy', 'personal@gmail.com', 500);
    clerk.signIn('personal@gmail.com', 'user_legacy');

    const denied = await resolveSessionUser(
      { userId: 'user_legacy', sessionId: 'sess_1' },
      { store, emailDomains: ['vu.lt'], clerk }
    );
    assert.equal(denied.ok, false);
    assert.equal(denied.status, 403);
    assert.equal(denied.code, 'email_not_allowed');

    clerk.addVerifiedEmail('user_legacy', 'student@mif.stud.vu.lt');
    const upgraded = await resolveSessionUser(
      { userId: 'user_legacy', sessionId: 'sess_1' },
      { store, emailDomains: ['vu.lt'], clerk }
    );
    assert.equal(upgraded.ok, true);
    assert.equal(upgraded.user.id, existing.id);
    assert.equal(upgraded.user.email, 'student@mif.stud.vu.lt');
    store.close();
  });

  it('rejects banned users immediately with 403 banned', async () => {
    const { store, clerk } = setup();
    clerk.signIn('jonas@vu.lt', 'user_j');
    const first = await resolveSessionUser(
      { userId: 'user_j', sessionId: 'sess_1' },
      { store, emailDomains: ['vu.lt'], clerk }
    );
    assert.equal(first.ok, true);
    store.blockUser(0, first.user.id, 'vandalism', 2000);

    const blocked = await resolveSessionUser(
      { userId: 'user_j', sessionId: 'sess_1' },
      { store, emailDomains: ['vu.lt'], clerk }
    );
    assert.equal(blocked.ok, false);
    assert.equal(blocked.status, 403);
    assert.equal(blocked.code, 'banned');
    store.close();
  });
});
