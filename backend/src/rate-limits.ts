import type { Request, Response } from 'express';
import rateLimit, { ipKeyGenerator, type RateLimitRequestHandler } from 'express-rate-limit';
import { positiveInt } from './env-number.js';
import { clientOf, rejections, requestPath, signedInOf, type RejectionLog } from './rejections.js';

// The limits of every endpoint, each counted on its own (see .env.example and docs/api.md).
// GET /health and the WebSocket /api/ws have none: the liveness check must always answer, and
// the live connections have WS_MAX_CONNECTIONS.
//
// Who is counted (MP-167): a request with a verified Clerk session counts for its user, one
// without counts for its IP. Campus Wi-Fi puts a whole lecture hall behind one address, so a
// limit per IP on the signed-in requests would refuse the hall long before any one student
// does too much. The limits per IP are left where nobody is known: the requests without a
// session (one bot or script), and the page and its files and GET /api/auth/config, which a
// browser fetches before it signs in; those are sized for a hall behind one address. A user
// cannot get around a limit by changing addresses either.
export type RateLimits = {
  // GET /api/palette, per client (the user, or the IP without a session)
  palettePerMinute: number;
  // GET /api/canvas/size, per client
  canvasSizePerMinute: number;
  // GET /api/canvas, per client: the costliest read, so the strictest of the reads
  canvasPerMinute: number;
  // POST /api/pixels per IP, for requests without a session (only a server without accounts
  // lets them get this far)
  pixelsPerMinute: number;
  // POST /api/pixels per user. Not the cooldown (MP-40, one placed pixel per N seconds, a rule
  // of the game answered by the route itself): this only stops a script flooding the route,
  // and counts every request, also those the cooldown refuses. So it stays well above what
  // the cooldown allows, and a person clicking quickly never meets it.
  pixelsPerUserPerMinute: number;
  // GET /api/cooldown, per client: a page asks it when it opens
  cooldownPerMinute: number;
  // GET /api/events, per client: a page whose WebSocket is refused (Cloudflare holds only
  // about 1400 from one address, MP-163) asks it every 2 to 4 seconds instead; a second
  // tab doubles that
  eventsPerMinute: number;
  // GET /api/history, per client: the History mode reads the log in pages of 50 000 events,
  // one after another, so a million events are 20 requests; the limit lets a page load that
  // three times a minute, and stops a script reading the whole log over and over
  historyPerMinute: number;
  // GET /api/auth/config, and GET /api/auth/me without a session, per IP, each counted on its
  // own. Every page asks /config before it signs in, so a hall behind one address shares it.
  authPerMinute: number;
  // GET /api/auth/me per user
  authPerUserPerMinute: number;
  // /api/admin, all its routes together, per client
  adminPerMinute: number;
  // Every /api route behind the session check, all together, counted before the check: per IP
  // for a request without a verified session (it is answered 401 or 403 next)
  sessionPerMinute: number;
  // The same routes together per user, also counted before the check: a verified Clerk
  // session is known by then, the account (banned? an allowed address?) is not yet
  sessionPerUserPerMinute: number;
  // POST /api/webhooks/clerk per IP: Clerk telling the server about deleted accounts. Clerk
  // sends one request per event and retries the refused ones later, so a few a minute are
  // normal; the limit only keeps unsigned junk from costing much.
  webhookPerMinute: number;
  // Everything else, per IP: the page itself, its scripts, styles, fonts and icons, and the
  // 404 page. A first visit fetches up to about 18 files (the page, its script and styles, an
  // icon, the manifest, two logos, a dozen fonts), and a browser asks again for each of them
  // on the next visit (they are not cached for long), so a hall of 1000 opening the page in
  // the same minute makes up to about 18 000 requests from one address.
  otherPerMinute: number;
};

export const DEFAULT_RATE_LIMITS: RateLimits = {
  palettePerMinute: 120,
  canvasSizePerMinute: 120,
  canvasPerMinute: 20,
  pixelsPerMinute: 300,
  pixelsPerUserPerMinute: 60,
  cooldownPerMinute: 120,
  eventsPerMinute: 60,
  historyPerMinute: 60,
  authPerMinute: 2_400,
  authPerUserPerMinute: 120,
  adminPerMinute: 120,
  sessionPerMinute: 600,
  sessionPerUserPerMinute: 600,
  webhookPerMinute: 60,
  otherPerMinute: 20_000,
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
    eventsPerMinute: positiveInt(env, 'RATE_LIMIT_EVENTS_PER_MINUTE', d.eventsPerMinute),
    historyPerMinute: positiveInt(env, 'RATE_LIMIT_HISTORY_PER_MINUTE', d.historyPerMinute),
    authPerMinute: positiveInt(env, 'RATE_LIMIT_AUTH_PER_MINUTE', d.authPerMinute),
    authPerUserPerMinute: positiveInt(
      env,
      'RATE_LIMIT_AUTH_PER_USER_PER_MINUTE',
      d.authPerUserPerMinute
    ),
    adminPerMinute: positiveInt(env, 'RATE_LIMIT_ADMIN_PER_MINUTE', d.adminPerMinute),
    sessionPerMinute: positiveInt(env, 'RATE_LIMIT_SESSION_PER_MINUTE', d.sessionPerMinute),
    sessionPerUserPerMinute: positiveInt(
      env,
      'RATE_LIMIT_SESSION_PER_USER_PER_MINUTE',
      d.sessionPerUserPerMinute
    ),
    webhookPerMinute: positiveInt(env, 'RATE_LIMIT_WEBHOOK_PER_MINUTE', d.webhookPerMinute),
    otherPerMinute: positiveInt(env, 'RATE_LIMIT_OTHER_PER_MINUTE', d.otherPerMinute),
  };
}

const MINUTE = 60 * 1000;
const TOO_MANY = 'Too many requests, please try again later.';

// One limit: its setting, for the log line of a refused request, and how many a minute
export type Limit = { name: string; limit: number };

type LimiterOptions = {
  // Which limit applies to a request: the one per IP, or the one per user
  pick: (res: Response) => Limit;
  // Who is counted
  key: (req: Request, res: Response) => string;
  error: string;
  windowMs: number;
  log: RejectionLog;
};

function build({ pick, key, error, windowMs, log }: LimiterOptions): RateLimitRequestHandler {
  return rateLimit({
    windowMs,
    limit: (_req, res) => pick(res).limit,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, error },
    keyGenerator: key,
    // The answer of the default handler, plus the log line
    handler(req, res, _next, options) {
      log.log(options.statusCode, req.method, requestPath(req), pick(res).name, clientOf(req, res));
      res.status(options.statusCode).send(options.message);
    },
  });
}

// The address as the default key of express-rate-limit has it: an IPv6 address by its /56,
// so one machine cannot count as many by changing the end of its address
const ipKey = (req: Request) => `ip ${ipKeyGenerator(req.ip ?? 'unknown')}`;

// A limit per IP for every request, signed in or not: `limit` requests in a minute (or an
// hour), then 429 with the usual error body. `name` is its setting, for the log line. Only
// where no user is known yet: the page and its files, GET /api/auth/config, the webhook.
export function limiter(
  name: string,
  limit: number,
  error = TOO_MANY,
  windowMs = MINUTE,
  log: RejectionLog = rejections
): RateLimitRequestHandler {
  return build({ pick: () => ({ name, limit }), key: ipKey, error, windowMs, log });
}

// A limit per client: per user for a request with a verified session (signedInOf), per IP for
// one without. `user` is the limit per user, the same as the one per IP when left out. On a
// route behind the session check, or after identify() (auth/guard.ts), which finds the user.
export function perClient(
  ip: Limit,
  user: Limit = ip,
  error = TOO_MANY,
  log: RejectionLog = rejections
): RateLimitRequestHandler {
  return build({
    pick: (res) => (signedInOf(res) === undefined ? ip : user),
    key: (req, res) => signedInOf(res) ?? ipKey(req),
    error,
    windowMs: MINUTE,
    log,
  });
}
