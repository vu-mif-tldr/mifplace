import type { IncomingMessage } from 'node:http';
import type { Request } from 'express';
import { describe, expect, test } from 'vitest';
import { clerkIdOf, emailOf, loadClerk, loadToken, userOfHeader } from './accounts.js';

const request = (authorization?: string) => ({ headers: { authorization } }) as Request;

describe('userOfHeader', () => {
  test('the number of a load-test token', () => {
    expect(userOfHeader(`Bearer ${loadToken(17)}`)).toBe(17);
    expect(userOfHeader('Bearer load-0')).toBe(0);
  });

  test('nobody without one', () => {
    expect(userOfHeader(undefined)).toBeUndefined();
    expect(userOfHeader(['Bearer load-1'])).toBeUndefined();
    expect(userOfHeader('Bearer eyJhbGciOi.real.jwt')).toBeUndefined();
    expect(userOfHeader('load-1')).toBeUndefined();
    expect(userOfHeader('Bearer load-1 ')).toBeUndefined();
    expect(userOfHeader('Bearer load--1')).toBeUndefined();
  });
});

describe('loadClerk', () => {
  const clerk = loadClerk();

  test('a token is a Clerk user with one session', () => {
    expect(clerk.getIdentity(request('Bearer load-5'))).toEqual({
      userId: 'load_5',
      sessionId: 'load_sess_5',
    });
    expect(clerk.getIdentity(request())).toBeUndefined();
  });

  test('the WebSocket upgrade reads the same header', async () => {
    const upgrade = { headers: { authorization: 'Bearer load-9' } } as IncomingMessage;
    await expect(clerk.authenticateUpgrade!(upgrade)).resolves.toEqual({
      userId: 'load_9',
      sessionId: 'load_sess_9',
    });
    await expect(clerk.authenticateUpgrade!({ headers: {} } as IncomingMessage)).resolves.toBe(
      undefined
    );
  });

  test('every user has a verified address the backend allows by default', async () => {
    await expect(clerk.getVerifiedEmails(clerkIdOf(3))).resolves.toEqual(['load-3@vu.lt']);
    expect(emailOf(3)).toBe('load-3@vu.lt');
    await expect(clerk.getVerifiedEmails('user_2abc')).resolves.toEqual([]);
  });

  test('no account was deleted', async () => {
    await expect(clerk.listedUserIds(['load_1', 'load_2'])).resolves.toEqual(
      new Set(['load_1', 'load_2'])
    );
    await expect(clerk.userExists('load_1')).resolves.toBe(true);
  });

  test('the middleware only passes the request on', () => {
    let called = false;
    clerk.middleware(request(), {} as never, () => {
      called = true;
    });
    expect(called).toBe(true);
  });
});
