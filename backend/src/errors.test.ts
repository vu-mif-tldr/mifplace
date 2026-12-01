import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AddressInfo } from 'node:net';
import http, { type Server } from 'node:http';
import { createApp, listen, type AppConfig } from './app.js';
import { ConsoleMailer } from './mailer.js';
import type { AuthOptions } from './auth/router.js';
import type { Sessions, SessionUser } from './auth/sessions.js';
import type { WaitlistStore } from './waitlist.js';
import { clientError } from './errors.js';

// Errors no route answers itself (errors.ts): the API error body, never the HTML page of
// Express with its stack trace.

const servers: Server[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(
    servers.splice(0).map((server) => new Promise<void>((resolve) => server.close(() => resolve())))
  );
});

const ADMIN: SessionUser = { id: 1, email: 'admin@mif.vu.lt', role: 'admin', tokenHash: 'h' };

// Accounts without a database: every request has the session of `user`, the store throws
// on whatever a test calls.
function accounts(user: SessionUser, store: Partial<AuthOptions['store']> = {}): AuthOptions {
  return {
    store: store as AuthOptions['store'],
    mailer: new ConsoleMailer(() => {}),
    publicUrl: 'http://localhost:3000/',
    emailDomains: ['vu.lt'],
    sessions: { authenticate: () => user } as unknown as Sessions,
  };
}

async function start(config: Partial<AppConfig> = {}) {
  const app = createApp({
    canvasSize: { width: 10, height: 10 },
    palette: [{ id: 0, color: '#000000' }],
    checkDbHealth: () => {},
    getCanvasState: () => ({ pixels: [], eventId: 0, timestamp: 0 }),
    appendEvent: () => 1,
    ...config,
  });
  const server = await listen(http.createServer(app), 0, '127.0.0.1');
  servers.push(server);
  const { port } = server.address() as AddressInfo;
  return `http://127.0.0.1:${port}`;
}

async function send(url: string, body: string, method = 'POST') {
  const response = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body,
  });
  const text = await response.text();
  return { status: response.status, type: response.headers.get('content-type') ?? '', text };
}

// The body is the error of the API, as JSON, and shows nothing of the server
function expectApiError(answer: { type: string; text: string }, expected: object) {
  expect(answer.type).toContain('application/json');
  expect(answer.text).not.toMatch(/<|\bat |node_modules|\/src\//);
  expect(JSON.parse(answer.text)).toEqual(expected);
}

const MALFORMED = '{"pos":0 5,"colorIndex":5}';
// Above the body limit of every route (request-limits.ts)
const OVERSIZED = JSON.stringify({ pos: 0, colorIndex: 0, pad: 'x'.repeat(110 * 1024) });

describe('a body the JSON parser cannot read', () => {
  it('POST /api/pixels: not JSON is a 400 with the API error', async () => {
    const base = await start();
    const answer = await send(`${base}/api/pixels`, MALFORMED);
    expect(answer.status).toBe(400);
    expectApiError(answer, { success: false, error: 'Malformed JSON body' });
  });

  it('POST /api/pixels: a body above the limit is a 413 with the API error', async () => {
    const base = await start();
    const answer = await send(`${base}/api/pixels`, OVERSIZED);
    expect(answer.status).toBe(413);
    expectApiError(answer, { success: false, error: 'Request body too large' });
  });

  it('POST /api/pixels with a session: not JSON is a 400 too', async () => {
    const base = await start({ auth: accounts({ ...ADMIN, role: 'user' }) });
    const answer = await send(`${base}/api/pixels`, MALFORMED);
    expect(answer.status).toBe(400);
    expectApiError(answer, { success: false, error: 'Malformed JSON body' });
  });

  it('POST /api/auth/login: not JSON is a 400 with the code invalid_request', async () => {
    const base = await start({ auth: accounts(ADMIN) });
    const answer = await send(`${base}/api/auth/login`, MALFORMED);
    expect(answer.status).toBe(400);
    expectApiError(answer, {
      success: false,
      code: 'invalid_request',
      error: 'Malformed JSON body',
    });
  });

  it('POST /api/auth/register: a body above the limit is a 413 with the code invalid_request', async () => {
    const base = await start({ auth: accounts(ADMIN) });
    const answer = await send(`${base}/api/auth/register`, OVERSIZED);
    expect(answer.status).toBe(413);
    expectApiError(answer, {
      success: false,
      code: 'invalid_request',
      error: 'Request body too large',
    });
  });

  it('POST /api/admin/...: not JSON is a 400 with the code invalid_request', async () => {
    const base = await start({ auth: accounts(ADMIN) });
    const answer = await send(`${base}/api/admin/users/2/block`, MALFORMED);
    expect(answer.status).toBe(400);
    expectApiError(answer, {
      success: false,
      code: 'invalid_request',
      error: 'Malformed JSON body',
    });
  });

  it('POST /api/waitlist: not JSON is a 400 with the API error', async () => {
    const base = await start({
      waitlist: {
        store: {} as WaitlistStore,
        mailer: new ConsoleMailer(() => {}),
        publicUrl: 'https://vu.place/',
      },
    });
    const answer = await send(`${base}/api/waitlist`, MALFORMED);
    expect(answer.status).toBe(400);
    expectApiError(answer, { success: false, error: 'Malformed JSON body' });
  });
});

describe('an unexpected error', () => {
  it('is logged and answered with 500, without the stack trace', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    // /health asks for the live stats again after a failure; a throw there leaves the route
    const base = await start({
      getLiveStats: () => {
        throw new Error('live stats broke at /srv/app/secret.ts');
      },
    });
    const response = await fetch(`${base}/health`);
    const answer = {
      type: response.headers.get('content-type') ?? '',
      text: await response.text(),
    };
    expect(response.status).toBe(500);
    expectApiError(answer, { success: false, error: 'Internal server error' });
    expect(answer.text).not.toContain('secret');
    expect(log).toHaveBeenCalledWith('%s %s failed:', 'GET', '/health', expect.any(Error));
  });

  it('in a router on a sub-path is a 500 with the code internal', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const base = await start({
      auth: accounts(ADMIN, {
        searchUsers: () => {
          throw new Error('database is locked');
        },
      }),
    });
    const response = await fetch(`${base}/api/admin/users?query=jonas`);
    const answer = {
      type: response.headers.get('content-type') ?? '',
      text: await response.text(),
    };
    expect(response.status).toBe(500);
    expectApiError(answer, { success: false, code: 'internal', error: 'Internal server error' });
    // The path without the query, which may hold an address
    expect(log).toHaveBeenCalledWith('%s %s failed:', 'GET', '/api/admin/users', expect.any(Error));
  });
});

describe('a request without an error', () => {
  it('still reaches the 404 at the end, not the error handler', async () => {
    const base = await start();
    const response = await fetch(`${base}/no-such-page`);
    expect(response.status).toBe(404);
  });

  it('valid JSON of the wrong shape is still answered by the schema', async () => {
    const base = await start();
    const answer = await send(`${base}/api/pixels`, '{"pos":"a","colorIndex":0}');
    expect(answer.status).toBe(400);
    expect(JSON.parse(answer.text)).toMatchObject({ success: false });
    expect(JSON.parse(answer.text).error).not.toBe('Malformed JSON body');
  });
});

describe('clientError', () => {
  it('takes only exposed 4xx errors', () => {
    expect(clientError({ status: 400, expose: true, type: 'entity.parse.failed' })).toEqual({
      status: 400,
      error: 'Malformed JSON body',
    });
    expect(clientError({ status: 415, expose: true, type: 'charset.unsupported' })).toEqual({
      status: 415,
      error: 'Unsupported charset',
    });
    expect(clientError({ status: 404, expose: true })).toEqual({
      status: 404,
      error: 'Not Found',
    });
    expect(clientError({ status: 400, expose: false })).toBeUndefined();
    expect(clientError({ status: 500, expose: true })).toBeUndefined();
    expect(clientError(new Error('boom'))).toBeUndefined();
    expect(clientError(undefined)).toBeUndefined();
  });
});
