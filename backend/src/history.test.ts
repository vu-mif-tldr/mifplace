import { afterEach, describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import Database from 'better-sqlite3';
import { MIGRATIONS_DIR, MifDb, loadMigrations, migrate } from '@mifplace/db';
import { HistoryPageSchema, type HistoryPage } from '@mifplace/shared';
import { createApp } from './app.js';
import type { AuthOptions, SessionUser } from './auth/clerk.js';
import { serializeCanvas } from './canvas-state.js';
import { readHistoryPage, type HistoryAnswer } from './history.js';

function openMifDb() {
  const db = new Database(':memory:');
  migrate(db, loadMigrations(MIGRATIONS_DIR));
  return new MifDb(db);
}

// Three pixels of user 0 at 1000, 1500 and 1400 (a clock that went back): ids 1, 2, 3
function threePixels() {
  const mif = openMifDb();
  mif.appendEvent({ user_id: 0, color_id: 5, position: 7 }, 1000);
  mif.appendEvent({ user_id: 0, color_id: 2, position: 0 }, 1500);
  mif.appendEvent({ user_id: 0, color_id: 5, position: 7 }, 1400);
  return mif;
}

function page(answer: HistoryAnswer): HistoryPage & { full: boolean } {
  if (answer.kind !== 'page') throw new Error(`expected a page, got ${answer.kind}`);
  return { ...HistoryPageSchema.parse(JSON.parse(answer.json)), full: answer.full };
}

describe('readHistoryPage', () => {
  it('reads the log from the start as columns, times as steps from the checkpoint', () => {
    const mif = threePixels();
    expect(page(readHistoryPage(mif, { eventId: 0, timestamp: 0 }))).toEqual({
      positions: [7, 0, 7],
      colorIds: [5, 2, 5],
      // 1000 after 0, then +500, then -100: the log is in id order, not in time order
      timeDeltas: [1000, 500, -100],
      eventId: 3,
      timestamp: 1400,
      lastEventId: 3,
      full: false,
    });
    mif.close();
  });

  it('pages through the log: each page starts at the checkpoint of the one before', () => {
    const mif = threePixels();
    const first = page(readHistoryPage(mif, { eventId: 0, timestamp: 0 }, 2));
    expect(first).toMatchObject({ positions: [7, 0], eventId: 2, timestamp: 1500, full: true });

    const second = page(
      readHistoryPage(mif, { eventId: first.eventId, timestamp: first.timestamp }, 2)
    );
    expect(second).toEqual({
      positions: [7],
      colorIds: [5],
      timeDeltas: [-100],
      eventId: 3,
      timestamp: 1400,
      lastEventId: 3,
      full: false,
    });
    mif.close();
  });

  it('answers an empty page with the same checkpoint at the end of the log', () => {
    const mif = threePixels();
    expect(page(readHistoryPage(mif, { eventId: 3, timestamp: 1400 }))).toEqual({
      positions: [],
      colorIds: [],
      timeDeltas: [],
      eventId: 3,
      timestamp: 1400,
      lastEventId: 3,
      full: false,
    });
    mif.close();
  });

  it('answers an empty page for an empty log', () => {
    const mif = openMifDb();
    expect(page(readHistoryPage(mif, { eventId: 0, timestamp: 0 }))).toMatchObject({
      positions: [],
      eventId: 0,
      timestamp: 0,
      lastEventId: 0,
    });
    mif.close();
  });

  it.each([
    ['an id the log does not have', { eventId: 9, timestamp: 1400 }],
    [
      'an id with another time (ids issued again after a restored backup)',
      { eventId: 2, timestamp: 1499 },
    ],
    ['the start with a time', { eventId: 0, timestamp: 5 }],
  ])('says the history changed for %s', (_name, checkpoint) => {
    const mif = threePixels();
    expect(readHistoryPage(mif, checkpoint)).toEqual({ kind: 'changed' });
    mif.close();
  });

  it('does not say who placed a pixel', () => {
    const mif = threePixels();
    const answer = readHistoryPage(mif, { eventId: 0, timestamp: 0 });
    expect(answer.kind === 'page' && answer.json).not.toMatch(/user/i);
    mif.close();
  });
});

describe('GET /api/history', () => {
  let server: Server | undefined;
  let mif: MifDb | undefined;

  afterEach(async () => {
    await new Promise<void>((resolve) => (server ? server.close(() => resolve()) : resolve()));
    mif?.close();
    server = undefined;
    mif = undefined;
  });

  async function start(pageEvents: number, historyPerMinute = 60, auth?: AuthOptions) {
    mif = threePixels();
    const db = mif;
    const app = createApp({
      auth,
      canvasSize: { width: 4, height: 4 },
      palette: [{ id: 2, color: '#ff0000' }],
      checkDbHealth: () => {},
      getCanvasSnapshot: () => serializeCanvas({ pixels: [], eventId: 0, timestamp: 0 }),
      appendEvent: () => 1,
      getHistory: (after) => readHistoryPage(db, after, pageEvents),
      rateLimits: { historyPerMinute },
    });
    server = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server!.once('listening', resolve));
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }

  async function get(base: string, query: string) {
    const response = await fetch(`${base}/api/history?${query}`);
    return {
      status: response.status,
      cache: response.headers.get('cache-control'),
      body: (await response.json()) as unknown,
    };
  }

  it('lets the browser keep a full page for an hour, never the last one', async () => {
    const base = await start(2);

    const first = await get(base, 'afterEventId=0&afterTimestamp=0');
    expect(first.status).toBe(200);
    expect(first.cache).toBe('private, max-age=3600');
    expect(HistoryPageSchema.parse(first.body)).toMatchObject({ eventId: 2, timestamp: 1500 });

    const last = await get(base, 'afterEventId=2&afterTimestamp=1500');
    expect(last.status).toBe(200);
    expect(last.cache).toBe('no-store');
    expect(last.body).toEqual({
      positions: [7],
      colorIds: [5],
      timeDeltas: [-100],
      eventId: 3,
      timestamp: 1400,
      lastEventId: 3,
    });
  });

  it('answers 409 history_changed for a checkpoint the log does not have', async () => {
    const base = await start(2);
    const { status, cache, body } = await get(base, 'afterEventId=2&afterTimestamp=1');
    expect(status).toBe(409);
    expect(cache).toBe('no-store');
    expect(body).toMatchObject({ success: false, code: 'history_changed' });
  });

  it.each([
    '',
    'afterEventId=0',
    'afterEventId=-1&afterTimestamp=0',
    'afterEventId=1.5&afterTimestamp=0',
  ])('answers 400 for %j', async (query) => {
    const base = await start(2);
    const { status, body } = await get(base, query);
    expect(status).toBe(400);
    expect(body).toMatchObject({ success: false });
  });

  it('has its own limit per minute', async () => {
    const base = await start(2, 2);
    await get(base, 'afterEventId=0&afterTimestamp=0');
    await get(base, 'afterEventId=0&afterTimestamp=0');
    expect((await get(base, 'afterEventId=0&afterTimestamp=0')).status).toBe(429);
  });

  describe('with accounts', () => {
    function signedIn(role: SessionUser['role']): AuthOptions {
      const user: SessionUser = {
        id: 1,
        clerkUserId: 'user_1',
        email: 'someone@mif.vu.lt',
        role,
        sessionId: 'sess_1',
      };
      return {
        store: {} as AuthOptions['store'],
        emailDomains: ['vu.lt'],
        authenticate: () => user,
      };
    }

    it('reads the history for an administrator', async () => {
      const base = await start(2, 60, signedIn('admin'));
      const { status, body } = await get(base, 'afterEventId=0&afterTimestamp=0');
      expect(status).toBe(200);
      expect(HistoryPageSchema.parse(body)).toMatchObject({ eventId: 2, timestamp: 1500 });
    });

    it('answers 403 forbidden to anybody else', async () => {
      const base = await start(2, 60, signedIn('user'));
      const { status, body } = await get(base, 'afterEventId=0&afterTimestamp=0');
      expect(status).toBe(403);
      expect(body).toMatchObject({ success: false, code: 'forbidden' });
    });
  });
});
