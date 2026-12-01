import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AddressInfo } from 'node:net';
import http, { type Server } from 'node:http';
import { createApp, listen, type AppConfig } from './app.js';
import type { Sessions, SessionUser } from './auth/sessions.js';
import { ConsoleMailer } from './mailer.js';
import { DEFAULT_RATE_LIMITS, rateLimitsFromEnv, type RateLimits } from './rate-limits.js';
import { rejections } from './rejections.js';

const servers: Server[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(
    servers.splice(0).map((server) => new Promise<void>((resolve) => server.close(() => resolve())))
  );
});

async function start(
  rateLimits: Partial<RateLimits>,
  config: Partial<AppConfig> = {}
): Promise<string> {
  const app = createApp({
    canvasSize: { width: 10, height: 10 },
    palette: [{ id: 0, color: '#000000' }],
    checkDbHealth: () => {},
    getCanvasState: () => ({ pixels: [], eventId: 0, timestamp: 0 }),
    appendEvent: () => 1,
    rateLimits,
    ...config,
  });
  const server = await listen(http.createServer(app), 0, '127.0.0.1');
  servers.push(server);
  const { port } = server.address() as AddressInfo;
  return `http://127.0.0.1:${port}`;
}

const pixel = (baseUrl: string) =>
  fetch(`${baseUrl}/api/pixels`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pos: 0, colorIndex: 0 }),
  });

// `allowed` answers with `ok`, the next one is 429 with `error`
async function expectLimit(
  request: () => Promise<Response>,
  allowed: number,
  ok: number,
  error: string
) {
  for (let i = 0; i < allowed; i += 1) expect((await request()).status).toBe(ok);
  const limited = await request();
  expect(limited.status).toBe(429);
  expect(await limited.json()).toEqual({ success: false, error });
}

const GENERAL = 'Too many requests, please try again later.';

describe('rate limits', () => {
  it('limits every endpoint with its own setting and its own count', async () => {
    const baseUrl = await start({
      palettePerMinute: 1,
      canvasSizePerMinute: 2,
      canvasPerMinute: 3,
      pixelsPerMinute: 4,
      otherPerMinute: 5,
    });
    await expectLimit(() => fetch(`${baseUrl}/api/palette`), 1, 200, GENERAL);
    await expectLimit(() => fetch(`${baseUrl}/api/canvas/size`), 2, 200, GENERAL);
    await expectLimit(
      () => fetch(`${baseUrl}/api/canvas`),
      3,
      200,
      'Too many requests for /api/canvas, please try again later.'
    );
    await expectLimit(
      () => pixel(baseUrl),
      4,
      201,
      'Too many pixel submissions, please try again later.'
    );
    // The page, its files and the 404 page share the last limit
    await expectLimit(() => fetch(`${baseUrl}/no-such-file`), 5, 404, GENERAL);
  });

  it('never limits /health', async () => {
    const baseUrl = await start({ otherPerMinute: 1, palettePerMinute: 1 });
    for (let i = 0; i < 5; i += 1) {
      expect((await fetch(`${baseUrl}/health`)).status).toBe(200);
    }
  });
});

// Accounts without a database: the cookie "user=<id>" is the session of that user. The
// clients are told apart by X-Forwarded-For from the trusted proxy, as behind Caddy.
async function startWithAccounts(rateLimits: Partial<RateLimits>): Promise<string> {
  const sessions = {
    authenticate(cookie: string | undefined): SessionUser | undefined {
      const id = /^user=(\d+)$/.exec(cookie ?? '')?.[1];
      return id ? { id: Number(id), email: 'x@vu.lt', role: 'user', tokenHash: id } : undefined;
    },
  } as unknown as Sessions;
  return start(rateLimits, {
    trustProxy: 'loopback',
    auth: {
      // No cooldown set by an administrator; the stub appendEvent above never refuses a pixel
      store: { getPixelCooldownMs: () => null } as unknown as NonNullable<
        AppConfig['auth']
      >['store'],
      mailer: new ConsoleMailer(() => {}),
      publicUrl: 'http://localhost:3000',
      emailDomains: ['vu.lt'],
      sessions,
    },
  });
}

// A pixel from user `user` at address `ip`
const pixelAs = (baseUrl: string, user: number, ip: string) =>
  fetch(`${baseUrl}/api/pixels`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: `user=${user}`,
      'X-Forwarded-For': ip,
      Origin: baseUrl,
    },
    body: JSON.stringify({ pos: 0, colorIndex: 0 }),
  });

describe('limits per user', () => {
  const PIXELS = 'Too many pixel submissions, please try again later.';

  it('counts the pixels of every user on its own behind one address', async () => {
    const log = vi.spyOn(rejections, 'log').mockReturnValue(true);
    const baseUrl = await startWithAccounts({ pixelsPerUserPerMinute: 2, pixelsPerMinute: 100 });
    await expectLimit(() => pixelAs(baseUrl, 1, '203.0.113.1'), 2, 201, PIXELS);
    // Another student on the same campus Wi-Fi is not limited with the first one
    expect((await pixelAs(baseUrl, 2, '203.0.113.1')).status).toBe(201);
    expect(log).toHaveBeenCalledWith(
      429,
      'POST',
      '/api/pixels',
      'RATE_LIMIT_PIXELS_PER_USER_PER_MINUTE',
      'user 1'
    );
  });

  it('follows a user to another address', async () => {
    vi.spyOn(rejections, 'log').mockReturnValue(true);
    const baseUrl = await startWithAccounts({ pixelsPerUserPerMinute: 2 });
    expect((await pixelAs(baseUrl, 1, '203.0.113.1')).status).toBe(201);
    expect((await pixelAs(baseUrl, 1, '198.51.100.2')).status).toBe(201);
    const limited = await pixelAs(baseUrl, 1, '192.0.2.3');
    expect(limited.status).toBe(429);
    expect(await limited.json()).toEqual({ success: false, error: PIXELS });
  });

  it('still counts per address on top', async () => {
    const log = vi.spyOn(rejections, 'log').mockReturnValue(true);
    const baseUrl = await startWithAccounts({ pixelsPerUserPerMinute: 100, pixelsPerMinute: 2 });
    expect((await pixelAs(baseUrl, 1, '203.0.113.1')).status).toBe(201);
    expect((await pixelAs(baseUrl, 2, '203.0.113.1')).status).toBe(201);
    expect((await pixelAs(baseUrl, 3, '203.0.113.1')).status).toBe(429);
    expect(log).toHaveBeenCalledWith(
      429,
      'POST',
      '/api/pixels',
      'RATE_LIMIT_PIXELS_PER_MINUTE',
      'ip 203.0.113.1'
    );
  });

  it('counts all routes with a session together per user', async () => {
    vi.spyOn(rejections, 'log').mockReturnValue(true);
    const baseUrl = await startWithAccounts({ sessionPerUserPerMinute: 2 });
    const palette = (user: number, ip: string) =>
      fetch(`${baseUrl}/api/palette`, {
        headers: { Cookie: `user=${user}`, 'X-Forwarded-For': ip },
      });
    expect((await palette(1, '203.0.113.1')).status).toBe(200);
    expect((await pixelAs(baseUrl, 1, '198.51.100.2')).status).toBe(201);
    expect((await palette(1, '192.0.2.3')).status).toBe(429);
    expect((await palette(2, '203.0.113.1')).status).toBe(200);
  });

  it('logs a refused request once per client and limit', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const baseUrl = await start({ palettePerMinute: 1 }, { trustProxy: 'loopback' });
    // An address of its own: the log of the server is shared by every test
    const from = (ip: string) =>
      fetch(`${baseUrl}/api/palette?secret=1`, { headers: { 'X-Forwarded-For': ip } });
    for (let i = 0; i < 4; i += 1) await from('192.0.2.99');
    await from('192.0.2.98');
    await from('192.0.2.98');
    // Without the query string, once per address
    expect(warn.mock.calls).toEqual([
      ['%s', 'Refused 429 GET /api/palette: RATE_LIMIT_PALETTE_PER_MINUTE, ip 192.0.2.99'],
      ['%s', 'Refused 429 GET /api/palette: RATE_LIMIT_PALETTE_PER_MINUTE, ip 192.0.2.98'],
    ]);
  });
});

describe('rateLimitsFromEnv', () => {
  it('uses the defaults when nothing is set, an empty value counts as unset', () => {
    expect(rateLimitsFromEnv({})).toEqual(DEFAULT_RATE_LIMITS);
    expect(rateLimitsFromEnv({ RATE_LIMIT_PIXELS_PER_MINUTE: '' })).toEqual(DEFAULT_RATE_LIMITS);
  });

  it('reads every setting', () => {
    expect(
      rateLimitsFromEnv({
        RATE_LIMIT_PALETTE_PER_MINUTE: '1',
        RATE_LIMIT_CANVAS_SIZE_PER_MINUTE: '2',
        RATE_LIMIT_CANVAS_PER_MINUTE: '3',
        RATE_LIMIT_PIXELS_PER_MINUTE: '4',
        RATE_LIMIT_WAITLIST_SIGNUP_PER_HOUR: '5',
        RATE_LIMIT_WAITLIST_CONFIRM_PER_MINUTE: '6',
        RATE_LIMIT_WAITLIST_UNSUBSCRIBE_PER_MINUTE: '7',
        RATE_LIMIT_OTHER_PER_MINUTE: '8',
        RATE_LIMIT_AUTH_REGISTER_PER_HOUR: '9',
        RATE_LIMIT_AUTH_LOGIN_PER_MINUTE: '10',
        RATE_LIMIT_AUTH_PASSWORD_PER_HOUR: '11',
        RATE_LIMIT_AUTH_PER_MINUTE: '12',
        RATE_LIMIT_ADMIN_PER_MINUTE: '13',
        RATE_LIMIT_SESSION_PER_MINUTE: '14',
        RATE_LIMIT_PIXELS_PER_USER_PER_MINUTE: '15',
        RATE_LIMIT_SESSION_PER_USER_PER_MINUTE: '16',
        RATE_LIMIT_COOLDOWN_PER_MINUTE: '17',
      })
    ).toEqual({
      palettePerMinute: 1,
      canvasSizePerMinute: 2,
      canvasPerMinute: 3,
      pixelsPerMinute: 4,
      waitlistSignupsPerHour: 5,
      waitlistConfirmPerMinute: 6,
      waitlistUnsubscribePerMinute: 7,
      otherPerMinute: 8,
      authRegisterPerHour: 9,
      authLoginPerMinute: 10,
      authPasswordPerHour: 11,
      authPerMinute: 12,
      adminPerMinute: 13,
      sessionPerMinute: 14,
      pixelsPerUserPerMinute: 15,
      sessionPerUserPerMinute: 16,
      cooldownPerMinute: 17,
    });
  });

  it.each(['0', '-1', '1.5', '1e3', ' 1', 'many'])('stops at start on %j', (value) => {
    expect(() => rateLimitsFromEnv({ RATE_LIMIT_PIXELS_PER_MINUTE: value })).toThrow(
      `Invalid RATE_LIMIT_PIXELS_PER_MINUTE: ${value}`
    );
  });
});
