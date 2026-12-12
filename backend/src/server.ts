import { MifDb, getDbVersion, loadDotEnv, openDb, resolveDbPath } from '@mifplace/db';
import { createHttpServer } from './request-limits.js';
import { createApp, listen } from './app.js';
import { pixelCooldownFromEnv } from './cooldown.js';
import type { CanvasStore } from './canvas-state.js';
import { areaRestorer, loadCanvas, pixelPlacer } from './canvas-log.js';
import type { CanvasSize, PaletteColor } from '@mifplace/shared';
import {
  createClerkProvider,
  resolveSessionUser,
  type AuthOptions,
  type ClerkAuthProvider,
} from './auth/clerk.js';
import { adminEmailsFromEnv, emailDomainsFromEnv } from './auth/config.js';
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

// Where the page is: used for waitlist email links and production configuration.
const publicUrl = process.env.PUBLIC_URL || (production ? undefined : `http://localhost:${PORT}`);
if (!publicUrl) {
  throw new Error('PUBLIC_URL must be set in production, e.g. https://vu.place (see .env.example)');
}
// Fails here, before the database is opened, if production has no SMTP settings.
const mailer = mailerFromEnv();
// The waitlist of vu.place before launch (POST /api/waitlist); in production only where asked for
const waitlistOn = onOff(process.env, 'WAITLIST_ENABLED', !production);
// All emails of the server together, see .env.example
const mailQuota = new HourlyQuota(positiveInt(process.env, 'MAIL_PER_HOUR', 40));
// Allowed email domains (defaults to vu.lt and all *.vu.lt subdomains; set ALLOWED_EMAIL_DOMAINS=* to allow any).
const emailDomains = emailDomainsFromEnv();
// Who is an administrator; fails here if an entry is not an address
const adminEmails = adminEmailsFromEnv();

// Clerk SDK requires CLERK_PUBLISHABLE_KEY and CLERK_SECRET_KEY in .env / environment.
const clerk: ClerkAuthProvider = createClerkProvider({
  publishableKey: process.env.CLERK_PUBLISHABLE_KEY,
  secretKey: process.env.CLERK_SECRET_KEY,
});

// Fails loudly if DB_PATH is not set or the file does not exist (run db:setup first).
const dbPath = resolveDbPath();
const db = openDb(dbPath);
let mifDb: MifDb;
let palette: PaletteColor[];
let canvasSize: CanvasSize;
let canvas: CanvasStore;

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

  const synced = mifDb.syncAdmins(adminEmails);
  console.log(
    `Administrators: ${adminEmails.length} in ADMIN_EMAILS, ${synced.promoted} given the role, ${synced.demoted} lost it`
  );
  const storedCooldown = mifDb.getPixelCooldownMs();
  console.log(
    storedCooldown === null
      ? `Pixel cooldown: ${pixelCooldownMs / 1000} s (PIXEL_COOLDOWN_SECONDS)`
      : `Pixel cooldown: ${storedCooldown / 1000} s, set by an administrator (PIXEL_COOLDOWN_SECONDS ${pixelCooldownMs / 1000} s is not used)`
  );
  const locks = mifDb.getActiveLocks();
  console.log(
    locks.length === 0
      ? 'Locked areas: none'
      : `Locked areas: ${locks.length} in force (${locks.map((l) => `${l.id}: (${l.x0}, ${l.y0})-(${l.x1}, ${l.y1})`).join(', ')})`
  );
  const { eventId, timestamp } = canvas.snapshot();
  console.log(`Canvas loaded up to event ${eventId} (${new Date(timestamp).toISOString()})`);
} catch (e) {
  db.close();
  throw e;
}

const resolvedAuthOptions: AuthOptions = {
  store: mifDb,
  emailDomains,
  allowedOrigins: liveOptions.allowedOrigins,
  adminEmails,
  publishableKey: process.env.CLERK_PUBLISHABLE_KEY,
  clerk,
  // An admin block or session revocation closes live WebSocket connections immediately
  onSessionsEnded: (ended) => live.endSessions(ended),
};
console.log(
  `Accounts: Clerk (${emailDomains.length > 0 ? emailDomains.join(', ') : 'any email domain'})`
);

const app = createApp({
  commit: process.env.APP_COMMIT,
  canvasSize,
  palette,
  checkDbHealth: () => mifDb.checkHealth(),
  getCanvasState: () => canvas.snapshot(),
  // live is started below; a pixel cannot arrive before the server listens
  appendEvent: pixelPlacer(mifDb, canvas, (placed) => live.publish(placed)),
  restoreArea: areaRestorer(mifDb, canvas, (placed) => live.publish(placed)),
  getLiveStats: () => live.stats(),
  rateLimits,
  trustProxy,
  waitlist: waitlistOptions(),
  auth: resolvedAuthOptions,
  pixelCooldownMs,
});

function waitlistOptions(): WaitlistOptions | undefined {
  if (!waitlistOn) {
    console.log('Waitlist: off (WAITLIST_ENABLED)');
    return undefined;
  }
  console.log(`Waitlist: on, email links point to ${publicUrl}`);
  return { store: mifDb, mailer, publicUrl: publicUrl!, quota: mailQuota };
}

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
    // Only a signed-in Clerk visitor may connect; verified from the upgrade's __session cookie
    // or Authorization header.
    async authenticate(_cookieHeader, request) {
      const identity = await clerk.authenticateUpgrade?.(request);
      if (!identity) return undefined;
      const result = await resolveSessionUser(identity, resolvedAuthOptions);
      if (!result.ok) return undefined;
      return { userId: result.user.id, session: result.user.sessionId };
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

  // Stop HTTP server and then close the database.
  server.close(() => {
    mifDb.close();
  });

  // Close idle HTTP keep-alive connections.
  server.closeIdleConnections();
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
