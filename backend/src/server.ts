import {
  MifDb,
  type NewEvent,
  getDbVersion,
  loadDotEnv,
  openDb,
  resolveDbPath,
} from '@mifplace/db';
import { createHttpServer } from './request-limits.js';
import { createApp, listen } from './app.js';
import { pixelCooldownFromEnv } from './cooldown.js';
import type { CanvasStore } from './canvas-state.js';
import { loadCanvas, placePixel } from './canvas-log.js';
import type { CanvasSize, PaletteColor } from '@mifplace/shared';
import { adminEmailsFromEnv, emailDomainsFromEnv } from './auth/config.js';
import { devAccountFromEnv } from './auth/dev-account.js';
import { prepareAccounts } from './auth/startup.js';
import { VERIFY_WITHIN_MS, type AuthOptions } from './auth/router.js';
import { createSessions, type Sessions } from './auth/sessions.js';
import { HourlyQuota } from './email-budget.js';
import { onOff, positiveInt } from './env-number.js';
import { liveOptionsFromEnv } from './live/config.js';
import { rateLimitsFromEnv } from './rate-limits.js';
import { startLiveServer } from './live/live-server.js';
import { mailerFromEnv } from './mailer.js';
import { CONFIRM_WITHIN_MS, type WaitlistOptions } from './waitlist.js';

// Settings come from the environment, then from .env in the repository root (see .env.example).
loadDotEnv();

const PORT: number = Number(process.env.PORT ?? 3000);
if (!Number.isInteger(PORT) || PORT < 0 || PORT > 65535) {
  throw new Error(`Invalid PORT: ${process.env.PORT}`);
}
const hostname: string = process.env.HOST ?? '127.0.0.1';

// Express "trust proxy" (see .env.example): "true", a number of hops, or addresses/subnets
// such as "loopback" or "uniquelocal". Unset: the app is reached directly, no proxy is trusted.
function parseTrustProxy(value: string | undefined): boolean | number | string {
  if (value === undefined || value === '' || value === 'false') return false;
  if (value === 'true') return true;
  if (/^\d+$/.test(value)) return Number(value);
  return value;
}
const trustProxy = parseTrustProxy(process.env.TRUST_PROXY);

// Fail here, before the database is opened, if a WS_* or RATE_LIMIT_* setting is not a
// positive integer.
const liveOptions = liveOptionsFromEnv();
const rateLimits = rateLimitsFromEnv();
// The cooldown between two pixels until an administrator sets one; fails here if not valid
const pixelCooldownMs = pixelCooldownFromEnv();

const production = process.env.NODE_ENV === 'production';

// Where the page is: the links in the emails point there, and https turns on the Secure
// cookie. Nothing works without sign-in, so production must say it; in development it
// defaults to this server.
const publicUrl = process.env.PUBLIC_URL || (production ? undefined : `http://localhost:${PORT}`);
if (!publicUrl) {
  throw new Error('PUBLIC_URL must be set in production, e.g. https://vu.place (see .env.example)');
}
// Fails here, before the database is opened, if production has no SMTP settings.
const mailer = mailerFromEnv();
// The waitlist of vu.place before launch (POST /api/waitlist); in production only where asked for
const waitlistOn = onOff(process.env, 'WAITLIST_ENABLED', !production);
// Fails here if the development account is set in production or is not valid
const devAccount = devAccountFromEnv();
// All emails of the server together, see .env.example
const mailQuota = new HourlyQuota(positiveInt(process.env, 'MAIL_PER_HOUR', 40));
const emailDomains = emailDomainsFromEnv();
// Who is an administrator; fails here if an entry is not an address
const adminEmails = adminEmailsFromEnv();

// Fails loudly if DB_PATH is not set or the file does not exist (run db:setup first).
const dbPath = resolveDbPath();
const db = openDb(dbPath);
let mifDb: MifDb;
let palette: PaletteColor[];
let canvasSize: CanvasSize;
let canvas: CanvasStore;
let sessions: Sessions;

try {
  // Version 0 means a file without any applied migration, MifDb cannot work with it.
  console.log(`Database: ${dbPath}, schema version ${getDbVersion(db)}`);
  if (getDbVersion(db) === 0) {
    throw new Error(`Database ${dbPath} has no schema, run "npm run db:setup:dev -w db" first`);
  }
  mifDb = new MifDb(db);
  console.log(`Last event id: ${mifDb.getLastEventId()}`);

  palette = mifDb.getPalette();
  // The frontend cannot work without colors, so fail at start instead of serving an empty list.
  if (palette.length === 0) throw new Error('palette table is empty');
  console.log(`Palette: ${palette.length} colors`);

  canvasSize = mifDb.getCanvasSize();
  console.log(`Canvas size: ${canvasSize.width}x${canvasSize.height}`);

  // Reads the whole event log once; after that GET /api/canvas is served from memory
  canvas = loadCanvas(mifDb, canvasSize);

  if (waitlistOn) {
    // Pending addresses whose link has expired are of no use, see confirmWithinMs.
    const removed = mifDb.removeExpiredWaitlist(Date.now() - CONFIRM_WITHIN_MS);
    if (removed > 0) console.log(`Waitlist: removed ${removed} expired unconfirmed addresses`);
  }
  removeExpiredAuth();

  // One object for the account routes, the check in front of the other routes and the
  // live server
  sessions = createSessions({ store: mifDb, publicUrl });

  const accounts = await prepareAccounts(mifDb, { adminEmails, devAccount });
  if (accounts.devUserId !== undefined) {
    console.log(`Development account ready: user ${accounts.devUserId} (DEV_USER_EMAIL)`);
  }
  console.log(
    `Administrators: ${adminEmails.length} in ADMIN_EMAILS, ${accounts.promoted} given the role, ${accounts.demoted} lost it`
  );
  const storedCooldown = mifDb.getPixelCooldownMs();
  console.log(
    storedCooldown === null
      ? `Pixel cooldown: ${pixelCooldownMs / 1000} s (PIXEL_COOLDOWN_SECONDS)`
      : `Pixel cooldown: ${storedCooldown / 1000} s, set by an administrator (PIXEL_COOLDOWN_SECONDS ${pixelCooldownMs / 1000} s is not used)`
  );
  const { eventId, timestamp } = canvas.snapshot();
  console.log(`Canvas loaded up to event ${eventId} (${new Date(timestamp).toISOString()})`);
} catch (e) {
  db.close();
  throw e;
}

const app = createApp({
  commit: process.env.APP_COMMIT,
  canvasSize,
  palette,
  checkDbHealth: () => mifDb.checkHealth(),
  getCanvasState: () => canvas.snapshot(),
  appendEvent: placeAndPublish,
  getLiveStats: () => live.stats(),
  rateLimits,
  trustProxy,
  waitlist: waitlistOptions(),
  auth: authOptions(),
  pixelCooldownMs,
});

// The log, memory and the live stream get the same event with the same timestamp, in one
// synchronous step: nothing can read memory or connect between the three. A pixel within the
// cooldown throws (CooldownError) before any of them changes.
function placeAndPublish(event: NewEvent, cooldownMs: number): number {
  const placed = placePixel(mifDb, canvas, event, Date.now(), cooldownMs);
  live.publish(placed);
  return placed.eventId;
}

function waitlistOptions(): WaitlistOptions | undefined {
  if (!waitlistOn) {
    console.log('Waitlist: off (WAITLIST_ENABLED)');
    return undefined;
  }
  console.log(`Waitlist: on, email links point to ${publicUrl}`);
  return { store: mifDb, mailer, publicUrl: publicUrl!, quota: mailQuota };
}

function authOptions(): AuthOptions {
  console.log(`Accounts: for ${emailDomains.join(', ')} addresses, the page is at ${publicUrl}`);
  return {
    store: mifDb,
    mailer,
    publicUrl: publicUrl!,
    emailDomains,
    quota: mailQuota,
    allowedOrigins: liveOptions.allowedOrigins,
    adminEmails,
    sessions,
    // A sign-out, a new password: the live connections of those sessions are closed too
    onSessionsEnded: (ended) => live.endSessions(ended),
  };
}

// Expired sessions and email links are of no use, and an account that never verified its
// address frees the address again.
function removeExpiredAuth(): void {
  // Housekeeping must never take the server down: it runs from a timer, where nothing
  // catches an exception. What was not removed now is removed the next hour.
  try {
    const now = Date.now();
    const removed = mifDb.removeExpiredAuth(now, now - VERIFY_WITHIN_MS);
    if (removed.sessions + removed.tokens + removed.users > 0) {
      console.log(
        `Accounts: removed ${removed.sessions} expired sessions, ${removed.tokens} expired email links, ${removed.users} unverified accounts`
      );
    }
  } catch (error) {
    console.error('Accounts: removing expired sessions and accounts failed:', error);
  }
}
// At start (above) and then every hour; unref: the timer does not keep the process alive
const authCleanup = setInterval(removeExpiredAuth, 60 * 60 * 1000).unref();

// The live server is attached before the port opens, so no upgrade request can arrive first.
// Everything in the log up to the loaded checkpoint is in the snapshot; later events go out live.
const server = createHttpServer(app);
const live = startLiveServer(
  server,
  {
    checkpoint: () => canvas.checkpoint,
    timestampOf: (id) => mifDb.getEventTimestamp(id),
    eventsBetween: (afterId, toId) =>
      mifDb
        .getEventsBetween(afterId, toId)
        .map((row) => ({ eventId: row.id, pos: row.position, colorId: row.color_id })),
  },
  {
    ...liveOptions,
    // Only a signed-in visitor may connect; the session rides on the cookie of the upgrade
    authenticate(cookieHeader) {
      const user = sessions.authenticate(cookieHeader);
      return user && { userId: user.id, session: user.tokenHash };
    },
  }
);

try {
  await listen(server, PORT, hostname);
} catch (error) {
  // Usually the port is taken by another backend (EADDRINUSE)
  console.error(`Cannot listen on http://${hostname}:${PORT}/: ${(error as Error).message}`);
  live.close();
  db.close();
  process.exit(1);
}
console.log(`Server running at http://${hostname}:${PORT}/`);
console.log(
  `Live updates at ws://${hostname}:${PORT}${liveOptions.path}: batches every ${liveOptions.batchMs} ms, up to ${liveOptions.maxConnections} connections`
);

let shuttingDown = false;

const shutdown = () => {
  if (shuttingDown) return;
  shuttingDown = true;

  // Stop the batches, the upgrades and the liveness check, close every client with 1001.
  // Without this server.close() would wait for the open WebSockets until Docker kills the process.
  live.close();
  clearInterval(authCleanup);

  // Stop HTTP server and then close the database.
  server.close(() => {
    mifDb.close();
  });

  // Close idle HTTP keep-alive connections.
  server.closeIdleConnections();
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
