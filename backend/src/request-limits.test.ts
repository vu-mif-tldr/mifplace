import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AddressInfo } from 'node:net';
import http, { type Server } from 'node:http';
import { createApp, listen, type AppConfig } from './app.js';
import type { AuthOptions, SessionUser } from './auth/clerk.js';
import {
  FORM_BODY_LIMIT,
  MAX_HEADER_BYTES,
  PIXEL_BODY_LIMIT,
  createHttpServer,
} from './request-limits.js';
import { rejections } from './rejections.js';
import { serializeCanvas } from './canvas-state.js';

// The size limit of every JSON body: 413 with the API error above it, and a line in the log.
// The limit of the headers.

const servers: Server[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(
    servers.splice(0).map((server) => new Promise<void>((resolve) => server.close(() => resolve())))
  );
});

const USER: SessionUser = {
  id: 42,
  clerkUserId: 'user_42',
  email: 'jonas@mif.vu.lt',
  role: 'admin',
  sessionId: 'sess_42',
};

async function start(config: Partial<AppConfig> = {}) {
  const app = createApp({
    canvasSize: { width: 10, height: 10 },
    palette: [{ id: 0, color: '#000000' }],
    checkDbHealth: () => {},
    getCanvasSnapshot: () => serializeCanvas({ pixels: [], eventId: 0, timestamp: 0 }),
    appendEvent: () => 1,
    ...config,
  });
  const server = await listen(http.createServer(app), 0, '127.0.0.1');
  servers.push(server);
  const { port } = server.address() as AddressInfo;
  return `http://127.0.0.1:${port}`;
}

// Accounts without a database: every request has the session of USER
const accounts = (): AuthOptions => ({
  store: { getPixelCooldownMs: () => null } as unknown as AuthOptions['store'],
  emailDomains: ['vu.lt'],
  authenticate: () => USER,
});

// A JSON body of exactly `bytes` bytes
function bodyOf(bytes: number, fields: object): string {
  const empty = JSON.stringify({ ...fields, pad: '' });
  return JSON.stringify({ ...fields, pad: 'x'.repeat(bytes - empty.length) });
}

async function post(url: string, body: string) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: new URL(url).origin },
    body,
  });
  return { status: response.status, body: (await response.json()) as object };
}

const TOO_LARGE = { success: false, error: 'Request body too large' };

describe('body limits', () => {
  it('POST /api/pixels takes a body up to its limit and refuses a larger one with 413', async () => {
    const log = vi.spyOn(rejections, 'log').mockReturnValue(true);
    const base = await start({ auth: accounts() });
    const pixel = { pos: 0, colorIndex: 0 };

    expect((await post(`${base}/api/pixels`, bodyOf(PIXEL_BODY_LIMIT, pixel))).status).toBe(201);
    const above = await post(`${base}/api/pixels`, bodyOf(PIXEL_BODY_LIMIT + 1, pixel));
    expect(above).toEqual({ status: 413, body: TOO_LARGE });
    // The user, never the body
    expect(log).toHaveBeenCalledExactlyOnceWith(
      413,
      'POST',
      '/api/pixels',
      'body limit 1024 bytes',
      'user 42'
    );
  });

  it('the forms take a larger body than a pixel, up to their own limit', async () => {
    const log = vi.spyOn(rejections, 'log').mockReturnValue(true);
    const base = await start({ auth: accounts() });
    const block = {};

    // Read and checked by the schema (no reason): 400, not 413
    const within = await post(`${base}/api/admin/users/1/block`, bodyOf(FORM_BODY_LIMIT, block));
    expect(within.status).toBe(400);
    const above = await post(`${base}/api/admin/users/1/block`, bodyOf(FORM_BODY_LIMIT + 1, block));
    expect(above).toEqual({ status: 413, body: { ...TOO_LARGE, code: 'invalid_request' } });
    expect(log).toHaveBeenCalledExactlyOnceWith(
      413,
      'POST',
      '/api/admin/users/1/block',
      'body limit 4096 bytes',
      'user 42'
    );
  });
});

describe('header limit', () => {
  it('answers 431 to headers above MAX_HEADER_BYTES, before the app sees the request', async () => {
    let seen = 0;
    const server = await listen(
      createHttpServer((_req, res) => {
        seen += 1;
        res.end('ok');
      }),
      0,
      '127.0.0.1'
    );
    servers.push(server);
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;

    expect((await fetch(url, { headers: { 'X-Pad': 'x'.repeat(4096) } })).status).toBe(200);
    const above = await fetch(url, { headers: { 'X-Pad': 'x'.repeat(MAX_HEADER_BYTES) } });
    expect(above.status).toBe(431);
    expect(seen).toBe(1);
  });
});
