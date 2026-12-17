import express, { type Response } from 'express';
import type { Server } from 'node:http';
import * as path from 'node:path';
import {
  LEGAL_PAGES,
  PlacePixelRequestSchema,
  positionSchema,
  zodErrorMessage,
  type CanvasSize,
  type CooldownErrorResponse,
  type CooldownResponse,
  type ErrorResponse,
  type HistoryChangedResponse,
  type LockedErrorResponse,
  type PaletteColor,
  type PlacePixelResponse,
  type RequestIdReusedResponse,
} from '@mifplace/shared';
import {
  CooldownError,
  LockedError,
  RequestIdReusedError,
  type NewEvent,
  type PlacementRules,
} from '@mifplace/db';
import { createAdminRouter, requireAdmin, type RestoreArea } from './auth/admin.js';
import { createAuthRouter, createClerkProvider, type AuthOptions } from './auth/clerk.js';
import { clerkWebhookHandlers } from './auth/clerk-deleted.js';
import type { SerializedCanvas } from './canvas-state.js';
import { identify, requireSession, sameOrigin, sessionUser } from './auth/guard.js';
import { PixelCooldown, cooldownState } from './cooldown.js';
import { PIXEL_BODY_LIMIT, jsonBody } from './request-limits.js';
import { apiErrors } from './errors.js';
import type { LiveStats } from './live/live-server.js';
import { parseResumeRequest, type Checkpoint } from './live/protocol.js';
import type { HistoryAnswer } from './history.js';
import { adminHealth, publicHealth, readHealth, sendHealth, type HealthSource } from './health.js';
import { DEFAULT_RATE_LIMITS, limiter, perClient, type RateLimits } from './rate-limits.js';
import { clientOf, rejections, requestPath } from './rejections.js';

export interface AppConfig {
  // Read once at start: the canvas size does not change while the server runs.
  canvasSize: CanvasSize;
  // Read once at start: the palette does not change while the server runs.
  palette: PaletteColor[];
  // The snapshot for GET /api/canvas, with the checkpoint of its last event, already serialized
  // (CanvasStore.serialized: once per change, not per request, MP-165)
  getCanvasSnapshot: () => SerializedCanvas;

  // The commit shown by GET /health: APP_COMMIT from the image build. Left out, "dev".
  commit?: string;
  // Throws if the database is not reachable. Injected so the app can be built without a database.
  checkDbHealth: () => void;
  // Saves a new pixel, sends it to the open pages and returns its event id. It throws
  // LockedError instead for a cell in a locked area (unless rules.ignoreLocks), and with a
  // cooldown (rules.cooldownMs) CooldownError when the user placed a pixel less than that
  // ago: the checks and the insert are one transaction (MifDb.appendEvent). An event with a
  // request_id the user has used before is a repeat: the id of the first event comes back,
  // nothing is saved or sent, and there is no cooldown check (or RequestIdReusedError).
  // `now` is the time of the request (milliseconds): the cooldown is checked against it and it
  // is the timestamp of the new event. The app passes it, so one clock serves the check, the
  // log and the answer.
  appendEvent: (event: NewEvent, rules: PlacementRules, now: number) => number;
  // Puts an area back the way it was at a moment, for POST /api/admin/restore (canvas-log.ts,
  // areaRestorer). Left out, that route does not exist.
  restoreArea?: RestoreArea;
  // The events after a checkpoint for GET /api/events, as the JSON of one live message (pixels
  // or reset): LiveServer.eventsAfter. Left out, that route does not exist.
  getEventsAfter?: (after: Checkpoint) => string;
  // One page of the history after a checkpoint for GET /api/history (MP-111): readHistoryPage
  // over the database. Left out, that route does not exist.
  getHistory?: (after: Checkpoint) => HistoryAnswer;
  // The WebSocket connections for GET /health. Left out, WS is empty (tests without a live server).
  getLiveStats?: () => LiveStats;
  // The rest of GET /health and GET /api/admin/health (health.ts, HealthMonitor), which also
  // counts the pixel inserts that failed. Left out, they report the database and WS only.
  health?: HealthSource;
  // The limits of every endpoint (rate-limits.ts); left out ones keep their defaults. Signed-in
  // requests count per user, so a lecture hall behind one campus address is not limited
  // together; the limits per IP are for the requests without a session and the page.
  rateLimits?: Partial<RateLimits>;
  // Express "trust proxy": which proxies may set X-Forwarded-For. Behind Caddy it must be set,
  // otherwise every request has the proxy's address and the limits per IP become global.
  trustProxy?: boolean | number | string;
  // The accounts (/api/auth/...). With them every other /api route needs a session. Left
  // out (tests of single routes; the server always passes it), there are no accounts, the
  // routes are open and pixels belong to the system user.
  auth?: AuthOptions;
  // The cooldown between two pixels of a user in milliseconds (PIXEL_COOLDOWN_SECONDS), until
  // an administrator sets another. It needs accounts: without auth there is none. Left out, 0.
  pixelCooldownMs?: number;
  // The built page (frontend/dist). Left out, ../frontend/dist from the working directory.
  staticPath?: string;
}

// User 0 of the database: it has no address and no password (migration 007). The seed
// scripts place pixels as it.
const SYSTEM_USER_ID = 0;

// Builds the Express app from plain values: it does not read .env or open the database,
// so tests can create it without any setup. server.ts wires in the real values.
export function createApp({
  commit = 'dev',
  canvasSize,
  palette,
  checkDbHealth: checkHealth,
  getCanvasSnapshot,
  appendEvent,
  restoreArea,
  getEventsAfter,
  getHistory,
  getLiveStats,
  health,
  rateLimits,
  trustProxy = false,
  auth,
  pixelCooldownMs = 0,
  staticPath,
}: AppConfig) {
  const app = express();
  app.set('trust proxy', trustProxy);

  // Every endpoint has its own limiter, counted on its own; /health has none, so the liveness
  // check stays available. A limiter goes before the body is parsed. Behind the session check
  // they count per user (perClient), elsewhere per IP (limiter).
  const limits = { ...DEFAULT_RATE_LIMITS, ...rateLimits };

  // Holds only palette ids, so any other colorIndex (missing, string, fraction, null...) is rejected.
  const paletteIds = new Set(palette.map(({ id }) => id));
  // The size does not change while the server runs, so the position check is built once
  const cell = positionSchema(canvasSize);

  const now = auth?.now ?? Date.now;
  // Read once per answer of GET /health or GET /api/admin/health
  const healthNow = () =>
    readHealth({ commit, checkDb: checkHealth, liveStats: getLiveStats, server: health, now });
  // One person, one pixel per cooldown (FR-8). Counted per account, so only with accounts.
  const cooldown = auth && new PixelCooldown(auth.store, pixelCooldownMs);

  if (auth) {
    const clerk = auth.authenticate ? undefined : (auth.clerk ?? createClerkProvider());
    const resolvedAuth: AuthOptions = clerk ? { ...auth, clerk } : auth;

    // Clerk's own servers telling us a user was deleted. They have no session and are not our
    // page: the signature of the request is the proof. So this comes first, before the Clerk
    // middleware, the session check and the same-origin check below.
    if (resolvedAuth.webhookSigningSecret) {
      app.post(
        '/api/webhooks/clerk',
        ...clerkWebhookHandlers(
          {
            signingSecret: resolvedAuth.webhookSigningSecret,
            store: resolvedAuth.store,
            onSessionsEnded: resolvedAuth.onSessionsEnded,
            now: resolvedAuth.now,
          },
          limits
        ),
        apiErrors()
      );
    }

    if (clerk) app.use('/api', clerk.middleware);
    // Who is signed in, for the limits per user from here on
    app.use('/api', identify(resolvedAuth));

    // Public auth inspection route (GET /api/auth/me)
    app.use('/api/auth', createAuthRouter(resolvedAuth, limits), apiErrors({ codes: true }));
    // Closed by default: everything under /api from here on needs a verified Clerk session,
    // so a route added below is protected without saying so. A request that changes something
    // must also come from our own page. The limiter goes first, so every request is counted
    // before the check answers or costs anything: per user with a verified Clerk session
    // (also a banned one, or one whose address is not allowed, which the check refuses), per
    // IP without one.
    app.use(
      '/api',
      perClient(
        { name: 'RATE_LIMIT_SESSION_PER_MINUTE', limit: limits.sessionPerMinute },
        { name: 'RATE_LIMIT_SESSION_PER_USER_PER_MINUTE', limit: limits.sessionPerUserPerMinute }
      ),
      requireSession(resolvedAuth),
      sameOrigin(resolvedAuth.allowedOrigins ?? [])
    );

    // For administrators only: what they can do to accounts, cooldowns, and the canvas
    app.use(
      '/api/admin',
      requireAdmin(),
      createAdminRouter(
        {
          store: resolvedAuth.store,
          cooldown: cooldown!,
          onSessionsEnded: resolvedAuth.onSessionsEnded,
          clerk,
          clerkTimeoutMs: resolvedAuth.clerkTimeoutMs,
          canvas: { size: canvasSize, paletteIds, restore: restoreArea },
          health: () => adminHealth(healthNow()),
          now: resolvedAuth.now,
        },
        limits
      ),
      apiErrors({ codes: true })
    );
  }

  app.get(
    '/api/palette',
    perClient({ name: 'RATE_LIMIT_PALETTE_PER_MINUTE', limit: limits.palettePerMinute }),
    (_req, res: Response<PaletteColor[]>) => {
      res.json(palette);
    }
  );

  app.get(
    '/api/canvas/size',
    perClient({ name: 'RATE_LIMIT_CANVAS_SIZE_PER_MINUTE', limit: limits.canvasSizePerMinute }),
    (_req, res: Response<CanvasSize>) => {
      res.json(canvasSize);
    }
  );

  const canvasLimiter = perClient(
    { name: 'RATE_LIMIT_CANVAS_PER_MINUTE', limit: limits.canvasPerMinute },
    undefined,
    'Too many requests for /api/canvas, please try again later.'
  );
  app.get('/api/canvas', canvasLimiter, (req, res: Response<Buffer | ErrorResponse>) => {
    // A failure is a 500 with the error body of the API, never a partial snapshot
    try {
      const snapshot = getCanvasSnapshot();
      // The gzipped bytes are made once per change, so Caddy, which skips a response that is
      // already encoded, does not compress the same 38 KiB for every page either. The rare
      // client without gzip gets the JSON as it is (and Caddy may still compress it).
      const gzip = req.acceptsEncodings('gzip') === 'gzip';
      res.vary('Accept-Encoding');
      if (gzip) res.set('Content-Encoding', 'gzip');
      res
        .set('Content-Type', 'application/json; charset=utf-8')
        .send(gzip ? snapshot.gzip : snapshot.json);
    } catch (error) {
      console.error('Canvas snapshot failed:', error);
      res.status(500).json({ success: false, error: 'Internal server error' });
    }
  });

  // The live updates for a page whose WebSocket is refused (MP-163: Cloudflare holds only about
  // 1400 sockets from one address): the page asks every few seconds with its checkpoint and gets
  // what a reconnecting socket would get first (docs/api.md, "Polling instead of the WebSocket").
  if (getEventsAfter) {
    app.get(
      '/api/events',
      perClient({ name: 'RATE_LIMIT_EVENTS_PER_MINUTE', limit: limits.eventsPerMinute }),
      (req, res: Response<string | ErrorResponse>) => {
        res.set('Cache-Control', 'no-store');
        const query = new URL(req.originalUrl, 'http://localhost').searchParams;
        const request = parseResumeRequest(query);
        // Unlike the socket, polling always needs a checkpoint: the page has one from its snapshot
        if (request.kind !== 'resume') {
          return res.status(400).json({
            success: false,
            error: 'afterEventId and afterTimestamp must both be non-negative integers',
          });
        }
        res.type('application/json').send(getEventsAfter(request.after));
      }
    );
  }

  // The history of the canvas, page by page, for its replay on the page (MP-111, FR-20; docs/api.md,
  // "History: GET /api/history"). A full page is a closed part of the log, so the browser keeps it
  // for an hour: opening the History mode again does not read the log again. The last page goes
  // on growing and is never kept. With accounts it is for administrators only: the others get
  // 403 forbidden and the page does not show them the History mode.
  if (getHistory) {
    app.get(
      '/api/history',
      perClient({ name: 'RATE_LIMIT_HISTORY_PER_MINUTE', limit: limits.historyPerMinute }),
      ...(auth ? [requireAdmin()] : []),
      (req, res: Response<string | ErrorResponse | HistoryChangedResponse>) => {
        const query = new URL(req.originalUrl, 'http://localhost').searchParams;
        const request = parseResumeRequest(query);
        if (request.kind !== 'resume') {
          res.set('Cache-Control', 'no-store');
          return res.status(400).json({
            success: false,
            error: 'afterEventId and afterTimestamp must both be non-negative integers',
          });
        }
        const answer = getHistory(request.after);
        if (answer.kind === 'changed') {
          res.set('Cache-Control', 'no-store');
          return res.status(409).json({
            success: false,
            code: 'history_changed',
            error: 'The log has no such event; read the history again from the start.',
          });
        }
        res.set('Cache-Control', answer.full ? 'private, max-age=3600' : 'no-store');
        res.type('application/json').send(answer.json);
      }
    );
  }

  // 503 only when the database does not answer. "degraded" is still 200: Docker keeps the
  // container healthy, a monitor outside reads `warnings` (docs/api.md, "Health").
  app.get('/health', (_req, res) => {
    const answer = publicHealth(healthNow());
    sendHealth(res, answer.status === 'down' ? 503 : 200, answer);
  });

  // The cooldown of the signed-in user, for a page that has just opened: placing tells the
  // rest. Behind the session check like every route here.
  if (cooldown) {
    app.get(
      '/api/cooldown',
      perClient({ name: 'RATE_LIMIT_COOLDOWN_PER_MINUTE', limit: limits.cooldownPerMinute }),
      (_req, res: Response<CooldownResponse>) => {
        res.set('Cache-Control', 'no-store');
        res.json({ success: true, ...cooldown.stateOf(sessionUser(res)!, now()) });
      }
    );
  }

  // A flood guard per user, not the cooldown (see rate-limits.ts); per IP without accounts
  const pixelLimiter = perClient(
    { name: 'RATE_LIMIT_PIXELS_PER_MINUTE', limit: limits.pixelsPerMinute },
    { name: 'RATE_LIMIT_PIXELS_PER_USER_PER_MINUTE', limit: limits.pixelsPerUserPerMinute },
    'Too many pixel submissions, please try again later.'
  );
  // jsonBody() fills req.body from the JSON body (413 above its limit); without it req.body
  // stays undefined
  app.post(
    '/api/pixels',
    pixelLimiter,
    jsonBody(PIXEL_BODY_LIMIT),
    (
      req,
      res: Response<
        | PlacePixelResponse
        | CooldownErrorResponse
        | LockedErrorResponse
        | RequestIdReusedResponse
        | ErrorResponse
      >
    ) => {
      // A missing or non-JSON body leaves req.body undefined, the schema rejects it too
      const body = PlacePixelRequestSchema.safeParse(req.body);
      if (!body.success) {
        return res.status(400).json({ success: false, error: zodErrorMessage(body.error) });
      }
      // The client computes the position, the server checks it is on the canvas
      const position = cell.safeParse(body.data);
      if (!position.success) {
        return res.status(400).json({ success: false, error: zodErrorMessage(position.error) });
      }
      const { colorIndex, requestId } = body.data;
      // Which colors exist is a rule of the server, not of the request shape
      if (!paletteIds.has(colorIndex)) {
        return res.status(400).json({ success: false, error: 'Color not in palette' });
      }
      const user = sessionUser(res);
      // The server is what enforces the cooldown, whatever the page shows (NFR-8): several
      // tabs or a script calling the API share one account and one log. An administrator
      // has none (FR-14).
      const cooldownMs = user && cooldown ? cooldown.forUser(user) : 0;
      // Locked areas hold for everybody but the administrators (FR-17), whatever the page shows
      const rules: PlacementRules = { cooldownMs, ignoreLocks: user?.role === 'admin' };
      // Read once: the database checks the cooldown against it and stores it with the event,
      // and the answer (the new cooldown, or Retry-After) is computed from the same instant.
      const placedAt = now();
      try {
        const eventId = appendEvent(
          {
            // Without accounts (see AppConfig.auth) nobody is signed in
            user_id: user?.id ?? SYSTEM_USER_ID,
            color_id: colorIndex,
            position: position.data,
            // A retry of a request whose answer was lost sends the same id (MP-71)
            ...(requestId === undefined ? {} : { request_id: requestId }),
          },
          rules,
          placedAt
        );
        return res.status(201).json({
          success: true,
          eventId,
          // With a request id this may be a repeat, whose pixel was placed some time ago: the
          // state is then read from the log, as GET /api/cooldown does. Without one the pixel is
          // new and its cooldown starts now.
          ...(requestId && user && cooldown
            ? cooldown.stateOf(user, placedAt)
            : cooldownState(cooldownMs, placedAt + cooldownMs, placedAt)),
        });
      } catch (error) {
        if (error instanceof RequestIdReusedError) {
          return res.status(422).json({
            success: false,
            code: 'request_id_reused',
            error: 'This requestId was already used for another pixel.',
          });
        }
        if (error instanceof LockedError) {
          const { x0, y0, x1, y1 } = error.lock;
          // Once per client and lock a minute, so a vandal at a lock shows in the server log
          rejections.log(
            423,
            req.method,
            requestPath(req),
            `locked area ${error.lock.id}`,
            clientOf(req, res)
          );
          return res.status(423).json({
            success: false,
            code: 'locked',
            error: 'An administrator locked this area: pixels cannot be placed here for now.',
            area: { x0, y0, x1, y1 },
          });
        }
        if (error instanceof CooldownError) {
          // At least 1: the database has just said it is not over yet
          const retryAfterMs = Math.max(1, error.nextPlacementAt - placedAt);
          const seconds = Math.ceil(retryAfterMs / 1000);
          res.set('Retry-After', String(seconds));
          return res.status(429).json({
            success: false,
            code: 'cooldown',
            error: `Wait ${seconds} s before placing another pixel.`,
            cooldownMs,
            nextPlacementAt: error.nextPlacementAt,
            retryAfterMs,
          });
        }
        console.error('Insert failed:', error);
        health?.noteWriteFailure(error);
        return res.status(500).json({ success: false, error: 'Insert failed' });
      }
    }
  );

  // Everything not answered above: the page itself, its files and the 404 page. Per IP, sized
  // for a hall opening the page at once (rate-limits.ts)
  app.use(limiter('RATE_LIMIT_OTHER_PER_MINUTE', limits.otherPerMinute));

  const STATIC_PATH = staticPath ?? path.join(process.cwd(), '../frontend/dist');

  // Vite puts the bundle (JS, CSS, the images it imports) in assets/ under names with a hash of
  // the content, and a new build that changes a file gives it a new name in index.html. So
  // these files never change under their name: browsers and Cloudflare keep them for a year
  // without asking again, and only the first request per Cloudflare server reaches Node (MP-64).
  // A name that is not there falls through to the 404 page below, which is not kept.
  app.use(
    '/assets',
    express.static(path.join(STATIC_PATH, 'assets'), { maxAge: '1y', immutable: true })
  );

  // Express serves static files (HTML, CSS, JS, etc.) from this directory.
  // It handles file lookup, Content-Type headers, and streaming automatically.
  app.use(express.static(STATIC_PATH));

  // The sign-up page of an invitation is the page itself: Clerk's links of an approval from the
  // waitlist (Clerk Dashboard → Paths → Sign-up, docs/development.md) lead to
  // /sign-up?__clerk_ticket=…, where the page shows Clerk's sign-up form (App.vue).
  app.get(['/sign-up', '/sign-up/'], (_req, res) => {
    res.sendFile(path.join(STATIC_PATH, 'index.html'));
  });

  // The rules and the privacy policy (FR-26): pages of their own, open without signing in
  for (const [route, file] of Object.entries(LEGAL_PAGES)) {
    app.get([route, `${route}/`], (_req, res) => {
      res.sendFile(path.join(STATIC_PATH, file));
    });
  }

  // Show our custom 404 page when no static file matches the request.
  app.use((_req, res) => {
    res.status(404).sendFile(path.join(STATIC_PATH, '404.html'));
  });

  // Last: an error of any route above (a body that is not JSON, one above the size limit of
  // jsonBody(), a throw in a handler) gets the API error body, never Express's HTML page
  // with the stack trace. Requests without an error skip it, so the 404 page above still
  // answers them.
  app.use(apiErrors());

  return app;
}

// Starts the server (http.createServer(app), so the WebSocket transport can be attached to it
// first). Resolves once it listens, rejects if it cannot (e.g. EADDRINUSE when another backend
// has the port): the server emits that as an error event, which would otherwise crash the process.
export function listen(server: Server, port: number, host: string): Promise<Server> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.off('error', reject);
      resolve(server);
    });
  });
}
