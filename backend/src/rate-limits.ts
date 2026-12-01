import type { Request, Response } from 'express';
import rateLimit, { type RateLimitRequestHandler } from 'express-rate-limit';
import { positiveInt } from './env-number.js';
import {
  clientOf,
  ipOf,
  rejections,
  requestPath,
  userOf,
  type RejectionLog,
} from './rejections.js';

// Requests per client IP, one limit for every endpoint, each counted on its own (see
// .env.example and docs/api.md). GET /health and the WebSocket /api/ws have none: the liveness
// check must always answer, and the live connections have WS_MAX_CONNECTIONS. The routes with
// a session are also counted per user (the *PerUser* limits): many students behind one campus
// address are not limited together by them, and one user cannot get around them by changing
// addresses.
export type RateLimits = {
  // GET /api/palette
  palettePerMinute: number;
  // GET /api/canvas/size
  canvasSizePerMinute: number;
  // GET /api/canvas: the costliest read, so the strictest of the reads
  canvasPerMinute: number;
  // POST /api/pixels per IP: protects the event log. Campus Wi-Fi puts many people behind one
  // address, so it is generous; the per-user limit below is the one a single person meets.
  pixelsPerMinute: number;
  // POST /api/pixels per user. Not the cooldown (MP-40, one placed pixel per N seconds, a rule
  // of the game answered by the route itself): this only stops a script flooding the route,
  // and counts every request, also those the cooldown refuses. So it stays well above what
  // the cooldown allows, and a person clicking quickly never meets it.
  pixelsPerUserPerMinute: number;
  // GET /api/cooldown: a page asks it when it opens
  cooldownPerMinute: number;
  // POST /api/waitlist. Campus Wi-Fi and dorms share addresses, so it is generous: the email
  // limits of the waitlist are what protects the mail quota.
  waitlistSignupsPerHour: number;
  // POST /api/waitlist/confirm
  waitlistConfirmPerMinute: number;
  // POST /api/waitlist/unsubscribe
  waitlistUnsubscribePerMinute: number;
  // POST /api/auth/register. Like the waitlist it is generous for shared addresses: what an
  // address can receive is limited by the email limits of the accounts.
  authRegisterPerHour: number;
  // POST /api/auth/login; wrong passwords are also counted per account (auth/router.ts)
  authLoginPerMinute: number;
  // POST /api/auth/password/forgot, /reset and /change, each counted on its own
  authPasswordPerHour: number;
  // POST /api/auth/verify and /logout, GET /api/auth/me, each counted on its own
  authPerMinute: number;
  // /api/admin, all its routes together
  adminPerMinute: number;
  // Every /api route behind the session check, all together, counted before the check: a
  // request without a session is answered 401 without reaching the limit of its route
  sessionPerMinute: number;
  // The same routes together per user, counted after the session check
  sessionPerUserPerMinute: number;
  // Everything else: the page itself, its scripts, styles and fonts, and the 404 page
  otherPerMinute: number;
};

export const DEFAULT_RATE_LIMITS: RateLimits = {
  palettePerMinute: 120,
  canvasSizePerMinute: 120,
  canvasPerMinute: 20,
  pixelsPerMinute: 300,
  pixelsPerUserPerMinute: 60,
  cooldownPerMinute: 120,
  waitlistSignupsPerHour: 30,
  waitlistConfirmPerMinute: 120,
  waitlistUnsubscribePerMinute: 120,
  authRegisterPerHour: 100,
  authLoginPerMinute: 60,
  authPasswordPerHour: 30,
  authPerMinute: 120,
  adminPerMinute: 120,
  sessionPerMinute: 600,
  sessionPerUserPerMinute: 600,
  otherPerMinute: 120,
};

// The limits from the environment, the defaults for what is not set
export function rateLimitsFromEnv(env: NodeJS.ProcessEnv = process.env): RateLimits {
  const d = DEFAULT_RATE_LIMITS;
  return {
    palettePerMinute: positiveInt(env, 'RATE_LIMIT_PALETTE_PER_MINUTE', d.palettePerMinute),
    canvasSizePerMinute: positiveInt(
      env,
      'RATE_LIMIT_CANVAS_SIZE_PER_MINUTE',
      d.canvasSizePerMinute
    ),
    canvasPerMinute: positiveInt(env, 'RATE_LIMIT_CANVAS_PER_MINUTE', d.canvasPerMinute),
    pixelsPerMinute: positiveInt(env, 'RATE_LIMIT_PIXELS_PER_MINUTE', d.pixelsPerMinute),
    pixelsPerUserPerMinute: positiveInt(
      env,
      'RATE_LIMIT_PIXELS_PER_USER_PER_MINUTE',
      d.pixelsPerUserPerMinute
    ),
    cooldownPerMinute: positiveInt(env, 'RATE_LIMIT_COOLDOWN_PER_MINUTE', d.cooldownPerMinute),
    waitlistSignupsPerHour: positiveInt(
      env,
      'RATE_LIMIT_WAITLIST_SIGNUP_PER_HOUR',
      d.waitlistSignupsPerHour
    ),
    waitlistConfirmPerMinute: positiveInt(
      env,
      'RATE_LIMIT_WAITLIST_CONFIRM_PER_MINUTE',
      d.waitlistConfirmPerMinute
    ),
    waitlistUnsubscribePerMinute: positiveInt(
      env,
      'RATE_LIMIT_WAITLIST_UNSUBSCRIBE_PER_MINUTE',
      d.waitlistUnsubscribePerMinute
    ),
    authRegisterPerHour: positiveInt(
      env,
      'RATE_LIMIT_AUTH_REGISTER_PER_HOUR',
      d.authRegisterPerHour
    ),
    authLoginPerMinute: positiveInt(env, 'RATE_LIMIT_AUTH_LOGIN_PER_MINUTE', d.authLoginPerMinute),
    authPasswordPerHour: positiveInt(
      env,
      'RATE_LIMIT_AUTH_PASSWORD_PER_HOUR',
      d.authPasswordPerHour
    ),
    authPerMinute: positiveInt(env, 'RATE_LIMIT_AUTH_PER_MINUTE', d.authPerMinute),
    adminPerMinute: positiveInt(env, 'RATE_LIMIT_ADMIN_PER_MINUTE', d.adminPerMinute),
    sessionPerMinute: positiveInt(env, 'RATE_LIMIT_SESSION_PER_MINUTE', d.sessionPerMinute),
    sessionPerUserPerMinute: positiveInt(
      env,
      'RATE_LIMIT_SESSION_PER_USER_PER_MINUTE',
      d.sessionPerUserPerMinute
    ),
    otherPerMinute: positiveInt(env, 'RATE_LIMIT_OTHER_PER_MINUTE', d.otherPerMinute),
  };
}

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const TOO_MANY = 'Too many requests, please try again later.';

type LimiterOptions = {
  name: string;
  limit: number;
  error: string;
  windowMs: number;
  // Who is counted; undefined lets the request through uncounted
  key?: (req: Request, res: Response) => string | undefined;
  // Who is named in the log line
  who: (req: Request, res: Response) => string;
  log: RejectionLog;
};

function build({ name, limit, error, windowMs, key, who, log }: LimiterOptions) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, error },
    ...(key && {
      keyGenerator: (req, res) => key(req, res) ?? '',
      skip: (req, res) => key(req, res) === undefined,
    }),
    // The answer of the default handler, plus the log line
    handler(req, res, _next, options) {
      log.log(options.statusCode, req.method, requestPath(req), name, who(req, res));
      res.status(options.statusCode).send(options.message);
    },
  });
}

// A limiter for one endpoint: `limit` requests per IP in a minute (or an hour), then 429 with
// the usual error body. `name` is its setting, for the log line of a refused request.
export function limiter(
  name: string,
  limit: number,
  error = TOO_MANY,
  windowMs = MINUTE,
  log: RejectionLog = rejections
): RateLimitRequestHandler {
  return build({ name, limit, error, windowMs, who: ipOf, log });
}

export const perHour = (name: string, limit: number, error?: string) =>
  limiter(name, limit, error, HOUR);

// The same per signed-in user, after requireSession. A request without a session (a server
// without accounts) is not counted here; its per-IP limit still applies.
export function perUser(
  name: string,
  limit: number,
  error = TOO_MANY,
  log: RejectionLog = rejections
): RateLimitRequestHandler {
  return build({
    name,
    limit,
    error,
    windowMs: MINUTE,
    key: (_req, res) => userOf(res),
    who: clientOf,
    log,
  });
}
