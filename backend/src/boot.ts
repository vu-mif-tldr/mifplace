import { MifDb, getDbVersion, openDb, resolveDbPath } from '@mifplace/db';
import { createHttpServer } from './request-limits.js';
import { createApp, listen } from './app.js';
import { pixelCooldownFromEnv } from './cooldown.js';
import type { CanvasEvent, CanvasStore } from './canvas-state.js';
import { areaRestorer, pixelPlacer, restoreCanvas } from './canvas-log.js';
import {
  CanvasSaver,
  canvasSnapshotOptionsFromEnv,
  type CanvasSnapshotOptions,
} from './canvas-snapshot.js';
import type { CanvasSize, PaletteColor } from '@mifplace/shared';
import {
  createClerkProvider,
  resolveSessionUser,
  type AuthOptions,
  type ClerkAuthProvider,
} from './auth/clerk.js';
import { forgetUsersDeletedInClerk, type ClerkUserDirectory } from './auth/clerk-deleted.js';
import { adminEmailsFromEnv, emailDomainsFromEnv } from './auth/config.js';
import { liveOptionsFromEnv } from './live/config.js';
import { readHistoryPage } from './history.js';
import { HealthMonitor } from './health.js';
import { rateLimitsFromEnv } from './rate-limits.js';
import type { TrustProxy } from './live/gateway.js';
import { startLiveServer, type LiveStats } from './live/live-server.js';

// The whole server: settings, database, canvas, HTTP and live updates. server.ts starts it with
// the real Clerk; the load test (tools/src/load/server.ts, docs/load-test.md) with accounts of
// its own, so that it measures exactly this wiring. The settings come from process.env: the
// caller loads .env first if it wants it.

export interface BootOptions {
  // Who signs in, and which accounts still exist (the check at start). Left out, Clerk with
  // CLERK_PUBLISHABLE_KEY and CLERK_SECRET_KEY.
  clerk?: ClerkAuthProvider & ClerkUserDirectory;
}

// What the start took, for the log and the load test
export interface BootResult {
  // Building the canvas in memory: the saved canvas plus the events after it, or the whole
  // event log (restoreCanvas)
  canvasLoadMs: number;
  // The last event read: where the live stream starts
  lastEventId: number;
  // The last event of the saved canvas the start used; null when it replayed the whole log
  canvasSavedUpTo: number | null;
  // Events read from the log on top of it (or all of them)
  canvasReplayedEvents: number;
  // What GET /health reports under WS, for the load test's probe (tools/src/load/server.ts)
  liveStats: () => LiveStats;
}

export async function startServer({ clerk: givenClerk }: BootOptions = {}): Promise<BootResult> {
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
  // How often the canvas is saved for the next start; fails here if not valid
  const snapshotOptions = canvasSnapshotOptionsFromEnv();

  // Allowed email domains (defaults to vu.lt and all *.vu.lt subdomains; set ALLOWED_EMAIL_DOMAINS=* to allow any).
  const emailDomains = emailDomainsFromEnv();
  // Who is an administrator; fails here if an entry is not an address
  const adminEmails = adminEmailsFromEnv();

  // Clerk SDK requires CLERK_PUBLISHABLE_KEY and CLERK_SECRET_KEY in .env / environment.
  const clerk =
    givenClerk ??
    createClerkProvider({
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
  let canvasLoadMs: number;
  let canvasSavedUpTo: number | null;
  let canvasReplayedEvents: number;
  let saver: CanvasSaver;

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

    // The saved canvas and the events after it, or the whole event log; after that
    // GET /api/canvas is served from memory
    const loadStart = performance.now();
    const restored = restoreCanvas(mifDb, canvasSize);
    canvasLoadMs = performance.now() - loadStart;
    canvas = restored.canvas;
    canvasSavedUpTo = restored.saved?.eventId ?? null;
    canvasReplayedEvents = restored.replayed;
    // Saved at once if anything was replayed (save does nothing otherwise), so a crash before
    // the first timer does not make the next start replay it all again
    saver = new CanvasSaver(
      mifDb,
      canvas,
      snapshotOptions,
      restored.saved
        ? { ...restored.saved, savedAt: restored.savedAt }
        : { eventId: 0, timestamp: 0 }
    );
    saver.save();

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
    const { eventId, timestamp } = canvas.checkpoint;
    const source =
      restored.saved === null
        ? `the whole log, ${restored.replayed} events (${restored.skipped})`
        : `the canvas saved at event ${restored.saved.eventId} and ${restored.replayed} events after it`;
    console.log(
      `Canvas loaded up to event ${eventId} (${new Date(timestamp).toISOString()}) from ${source} in ${Math.round(canvasLoadMs)} ms`
    );
    console.log(
      `Canvas saved for the next start: ${describeSnapshotOptions(snapshotOptions)}, and at shutdown`
    );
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
    // An admin block, a session revocation or an account deleted in Clerk closes live WebSocket
    // connections immediately
    onSessionsEnded: (ended) => live.endSessions(ended),
    // Empty counts as unset, like the other settings
    webhookSigningSecret: process.env.CLERK_WEBHOOK_SIGNING_SECRET || undefined,
  };
  console.log(
    `Accounts: Clerk (${emailDomains.length > 0 ? emailDomains.join(', ') : 'any email domain'})`
  );
  console.log(
    resolvedAuthOptions.webhookSigningSecret
      ? 'Clerk webhook: POST /api/webhooks/clerk (user.deleted)'
      : 'Clerk webhook: off, CLERK_WEBHOOK_SIGNING_SECRET is not set; accounts deleted in Clerk are only found at start'
  );

  // Every event applied to the canvas goes out live and counts towards the next save
  function onApplied(placed: CanvasEvent) {
    live.publish(placed);
    saver.noteEvent();
  }

  // What GET /health and GET /api/admin/health report about the process, the disk and the canvas
  const health = new HealthMonitor({
    dbPath,
    canvas: () => ({ checkpoint: canvas.checkpoint, save: saver.status() }),
    start: { canvasLoadMs: Math.round(canvasLoadMs), canvasReplayedEvents },
    clerkWebhook: resolvedAuthOptions.webhookSigningSecret !== undefined,
  });

  const app = createApp({
    commit: process.env.APP_COMMIT,
    canvasSize,
    palette,
    checkDbHealth: () => mifDb.checkHealth(),
    getCanvasSnapshot: () => canvas.serialized(),
    // live is started below; a pixel cannot arrive before the server listens
    appendEvent: pixelPlacer(mifDb, canvas, onApplied),
    restoreArea: areaRestorer(mifDb, canvas, onApplied),
    // For the pages whose WebSocket is refused (MP-163)
    getEventsAfter: (after) => live.eventsAfter(after),
    // The history for the History mode of the page (MP-111)
    getHistory: (after) => readHistoryPage(mifDb, after),
    getLiveStats: () => live.stats(),
    health,
    rateLimits,
    trustProxy,
    auth: resolvedAuthOptions,
    pixelCooldownMs,
  });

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
      // The proxies Express trusts (TRUST_PROXY), so a live connection gets the same client
      // address as an HTTP request
      trustProxy: app.get('trust proxy fn') as TrustProxy,
      // Only a signed-in Clerk visitor may connect; verified from the upgrade's __session cookie
      // or Authorization header.
      async authenticate(_cookieHeader, request) {
        const identity = await clerk.authenticateUpgrade?.(request);
        if (!identity) return undefined;
        const result = await resolveSessionUser(identity, resolvedAuthOptions);
        // Without a session (an API key) there is nothing to end the connection by
        if (!result.ok || result.user.sessionId === null) return undefined;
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
    saver.stop();
    health.stop();
    db.close();
    process.exit(1);
  }
  saver.start();
  console.log(`Server running at http://${hostname}:${PORT}/`);
  console.log(
    `Live updates at ws://${hostname}:${PORT}${liveOptions.path}: batches every ${liveOptions.batchMs} ms, up to ${liveOptions.maxConnections} connections`
  );

  // Accounts deleted in Clerk while no webhook reached us. In the background, after the port is
  // open: a slow or unreachable Clerk does not hold up the start, and the live connections of an
  // emptied account can already be closed.
  void forgetUsersDeletedInClerk({
    store: mifDb,
    clerk,
    onSessionsEnded: resolvedAuthOptions.onSessionsEnded,
  });

  let shuttingDown = false;

  function saveAtShutdown() {
    if (saver.save()) console.log(`Canvas saved at event ${saver.savedCheckpoint.eventId}`);
  }

  const shutdown = () => {
    if (shuttingDown) return;
    shuttingDown = true;

    // Stop the batches, the upgrades and the liveness check, close every client with 1001.
    // Without this server.close() would wait for the open WebSockets until Docker kills the process.
    live.close();

    // Save the canvas now, in case the HTTP server does not finish before Docker kills the
    // process, and again once the last request is done, if one still placed a pixel
    saver.stop();
    health.stop();
    saveAtShutdown();

    // Stop HTTP server and then close the database.
    server.close(() => {
      saveAtShutdown();
      mifDb.close();
    });

    // Close idle HTTP keep-alive connections.
    server.closeIdleConnections();
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  return {
    canvasLoadMs,
    lastEventId: canvas.checkpoint.eventId,
    canvasSavedUpTo,
    canvasReplayedEvents,
    liveStats: () => live.stats(),
  };
}

function describeSnapshotOptions({ everyEvents, everyMs }: CanvasSnapshotOptions): string {
  const triggers = [
    everyEvents > 0 ? `every ${everyEvents} events` : undefined,
    everyMs > 0 ? `every ${everyMs / 1000} s` : undefined,
  ].filter((t) => t !== undefined);
  return triggers.length > 0
    ? `${triggers.join(' or ')} (CANVAS_SNAPSHOT_EVENTS, CANVAS_SNAPSHOT_SECONDS)`
    : 'not while running (CANVAS_SNAPSHOT_EVENTS and CANVAS_SNAPSHOT_SECONDS are 0)';
}
