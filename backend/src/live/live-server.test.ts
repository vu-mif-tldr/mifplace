import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import { createApp } from '../app.js';
import { CanvasStore } from '../canvas-state.js';
import {
  SIGNED_OUT_CODE,
  startLiveServer,
  type LiveServer,
  type LiveServerOptions,
} from './live-server.js';

// The app and the live server wired as server.ts does it, with the canvas in memory instead of
// the database: POST /api/pixels stores the pixel, applies it and publishes it in one step.

const servers: http.Server[] = [];
const liveServers: LiveServer[] = [];
const clients: WebSocket[] = [];

async function start(options: Partial<LiveServerOptions> = {}) {
  const canvas = new CanvasStore({ width: 10, height: 10 });
  // The event log of this test server, what MifDb holds in production
  const events: { eventId: number; pos: number; colorId: number; timestamp: number }[] = [];
  let now = 1_760_000_000_000;

  const app = createApp({
    canvasSize: { width: 10, height: 10 },
    palette: [
      { id: 5, color: '#FFFFFF' },
      { id: 12, color: '#FF0000' },
    ],
    checkDbHealth: () => {},
    getCanvasSnapshot: () => canvas.serialized(),
    appendEvent(event) {
      const placed = {
        eventId: events.length + 1,
        pos: event.position,
        colorId: event.color_id,
        timestamp: now++,
      };
      events.push(placed);
      canvas.apply(placed);
      live.publish(placed);
      return placed.eventId;
    },
    getEventsAfter: (after) => live.eventsAfter(after),
    getLiveStats: () => live.stats(),
    rateLimits: { pixelsPerMinute: 1000 },
  });

  const server = http.createServer(app);
  servers.push(server);
  const live = startLiveServer(
    server,
    {
      checkpoint: () => canvas.checkpoint,
      timestampOf: (id) => events[id - 1]?.timestamp,
      eventsBetween: (afterId, toId) => events.slice(afterId, toId),
    },
    {
      path: '/api/ws',
      maxConnections: 10,
      allowedOrigins: [],
      maxPayload: 1024,
      maxBufferedBytes: 1024 * 1024,
      maxBufferedTotal: 64 * 1024 * 1024,
      batchMs: 20,
      maxBacklog: 100,
      onlineMs: 20,
      ...options,
    }
  );
  liveServers.push(live);

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return { http: `http://127.0.0.1:${port}`, ws: `ws://127.0.0.1:${port}/api/ws`, live };
}

// Collects the text messages and the close code from the moment the socket is created: a reset
// and the close after it arrive right after the upgrade, before a listener added later would run.
// The online counts go to their own list, so the other tests see only pixels and resets.
function connect(
  url: string,
  // The Cookie header of the upgrade request, for a server with accounts
  cookie?: string
): Promise<{
  ws: WebSocket;
  messages: unknown[];
  online: number[];
  closed: Promise<number>;
}> {
  const ws = new WebSocket(url, cookie ? { headers: { cookie } } : undefined);
  clients.push(ws);
  const messages: unknown[] = [];
  const online: number[] = [];
  ws.on('message', (data, isBinary) => {
    // The page reads JSON from text frames; a binary one would reach it as a Blob (MP-164)
    if (isBinary) {
      messages.push({ binaryFrame: true });
      return;
    }
    const message = JSON.parse(data.toString()) as { type: string; count?: number };
    if (message.type === 'online') online.push(message.count!);
    else messages.push(message);
  });
  const closed = new Promise<number>((resolve) => ws.once('close', resolve));
  return new Promise((resolve, reject) => {
    ws.once('open', () => resolve({ ws, messages, online, closed }));
    ws.once('error', reject);
  });
}

async function place(base: string, pos: number, colorIndex: number) {
  const response = await fetch(`${base}/api/pixels`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pos, colorIndex }),
  });
  expect(response.status).toBe(201);
  return (await response.json()) as { eventId: number };
}

afterEach(async () => {
  for (const live of liveServers.splice(0)) live.close();
  for (const ws of clients.splice(0)) {
    ws.on('error', () => {});
    ws.terminate();
  }
  await Promise.all(
    servers.splice(0).map((s) => new Promise<void>((resolve) => s.close(() => resolve())))
  );
});

describe('live server', () => {
  it('tells a new page how many pages are connected, and everyone when it changes', async () => {
    const { ws } = await start();
    const a = await connect(ws);
    await vi.waitFor(() => expect(a.online).toEqual([1]));
    // The announcement of a's own connect is due by now: a already has that count (MP-161)
    await new Promise((resolve) => setTimeout(resolve, 60));

    const b = await connect(ws);
    await vi.waitFor(() => expect(a.online).toEqual([1, 2]));
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(b.online).toEqual([2]);

    b.ws.close();
    await vi.waitFor(() => expect(a.online).toEqual([1, 2, 1]));
  });

  it('tells a page that joins inside an interval its count once', async () => {
    const { ws } = await start({ onlineMs: 100 });
    const a = await connect(ws);
    const b = await connect(ws);
    await vi.waitFor(() => expect(a.online).toEqual([1, 2]), { timeout: 1000 });
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(a.online).toEqual([1, 2]);
    expect(b.online).toEqual([2]);
  });

  it('sends the count of a wave of connects as one message', async () => {
    const { ws } = await start({ onlineMs: 200 });
    const a = await connect(ws);
    await Promise.all([connect(ws), connect(ws), connect(ws)]);
    await vi.waitFor(() => expect(a.online).toEqual([1, 4]), { timeout: 1000 });
  });

  it('tells a page that gets a reset nothing about the others', async () => {
    const { ws } = await start();
    const reset = await connect(`${ws}?afterEventId=1`);
    await reset.closed;
    expect(reset.online).toEqual([]);
  });

  it('sends a stored pixel to every connected client, the sender included', async () => {
    const { http, ws } = await start();
    const a = await connect(ws);
    const b = await connect(ws);

    const { eventId } = await place(http, 4, 12);

    const expected = {
      type: 'pixels',
      pixels: [[eventId, 4, 12]],
      eventId,
      timestamp: 1_760_000_000_000,
    };
    await vi.waitFor(() => expect(a.messages).toEqual([expected]));
    await vi.waitFor(() => expect(b.messages).toEqual([expected]));
  });

  it('sends the pixels of one batch as one message', async () => {
    const { http, ws } = await start({ batchMs: 200 });
    const { messages } = await connect(ws);

    await place(http, 1, 5);
    await place(http, 2, 12);

    await vi.waitFor(
      () =>
        expect(messages).toEqual([
          {
            type: 'pixels',
            pixels: [
              [1, 1, 5],
              [2, 2, 12],
            ],
            eventId: 2,
            timestamp: 1_760_000_000_001,
          },
        ]),
      { timeout: 1000 }
    );
  });

  it('matches the format of docs/api.md: the snapshot checkpoint continues into the stream', async () => {
    const { http, ws } = await start();
    await place(http, 1, 5);
    const snapshot = (await (await fetch(`${http}/api/canvas`)).json()) as {
      eventId: number;
      timestamp: number;
    };
    expect(snapshot).toMatchObject({ eventId: 1, timestamp: 1_760_000_000_000 });

    // Resume from the snapshot once its event went out: nothing to catch up, the next pixel
    // comes as a batch
    await new Promise((resolve) => setTimeout(resolve, 60));
    const { messages } = await connect(
      `${ws}?afterEventId=${snapshot.eventId}&afterTimestamp=${snapshot.timestamp}`
    );
    await place(http, 2, 12);
    await vi.waitFor(() =>
      expect(messages).toEqual([
        { type: 'pixels', pixels: [[2, 2, 12]], eventId: 2, timestamp: 1_760_000_000_001 },
      ])
    );
  });

  it('may repeat stored but unsent events to a resuming client, which skips them', async () => {
    const { http, ws } = await start({ batchMs: 200 });
    await place(http, 1, 5);
    // Connects before the batch with event 1 went out: the batch is one string for everyone
    const { messages } = await connect(`${ws}?afterEventId=1&afterTimestamp=1760000000000`);
    await place(http, 2, 12);

    await vi.waitFor(
      () =>
        expect(messages).toEqual([
          {
            type: 'pixels',
            pixels: [
              [1, 1, 5],
              [2, 2, 12],
            ],
            eventId: 2,
            timestamp: 1_760_000_000_001,
          },
        ]),
      { timeout: 1000 }
    );
  });

  it('sends the missed events to a reconnecting client, then the live batches', async () => {
    const { http, ws } = await start();
    await place(http, 1, 5);
    await place(http, 2, 12);
    await place(http, 3, 5);
    // All three batches went out
    await new Promise((resolve) => setTimeout(resolve, 60));

    // A page that applied event 1 and lost the connection
    const { messages } = await connect(`${ws}?afterEventId=1&afterTimestamp=1760000000000`);
    await vi.waitFor(() =>
      expect(messages).toEqual([
        {
          type: 'pixels',
          pixels: [
            [2, 2, 12],
            [3, 3, 5],
          ],
          eventId: 3,
          timestamp: 1_760_000_000_002,
        },
      ])
    );

    await place(http, 4, 12);
    await vi.waitFor(() => expect(messages).toHaveLength(2));
    expect(messages[1]).toEqual({
      type: 'pixels',
      pixels: [[4, 4, 12]],
      eventId: 4,
      timestamp: 1_760_000_000_003,
    });
  });

  it('answers reset to a checkpoint further behind than maxBacklog', async () => {
    const { http, ws } = await start({ maxBacklog: 1 });
    await place(http, 1, 5);
    await place(http, 2, 12);
    await place(http, 3, 5);
    await new Promise((resolve) => setTimeout(resolve, 60));

    const behind = await connect(`${ws}?afterEventId=1&afterTimestamp=1760000000000`);
    expect(await behind.closed).toBe(1000);
    expect(behind.messages).toEqual([{ type: 'reset' }]);

    // One behind is within the backlog
    const near = await connect(`${ws}?afterEventId=2&afterTimestamp=1760000000001`);
    await vi.waitFor(() => expect(near.messages).toHaveLength(1));
    expect(near.messages[0]).toMatchObject({ type: 'pixels', pixels: [[3, 3, 5]] });
  });

  it('answers reset to a client with only one resume parameter and closes it', async () => {
    const { ws } = await start();
    const { closed, messages } = await connect(`${ws}?afterEventId=1`);
    expect(await closed).toBe(1000);
    expect(messages).toEqual([{ type: 'reset' }]);
  });

  it('answers reset to a checkpoint this log does not know, pending batch or not', async () => {
    const { http, ws } = await start({ batchMs: 200 });
    await place(http, 1, 5);

    // Ahead of the last event, and the last event with another time (a restored database)
    const ahead = await connect(`${ws}?afterEventId=7&afterTimestamp=1`);
    const mismatch = await connect(`${ws}?afterEventId=1&afterTimestamp=1`);
    expect(await ahead.closed).toBe(1000);
    expect(await mismatch.closed).toBe(1000);
    // The batch with event 1 went out after the resets, not to the closed connections
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(ahead.messages).toEqual([{ type: 'reset' }]);
    expect(mismatch.messages).toEqual([{ type: 'reset' }]);
  });

  it('sends nothing to a client without a checkpoint until a pixel is placed', async () => {
    const { http, ws } = await start();
    const { messages } = await connect(ws);
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(messages).toEqual([]);

    await place(http, 3, 5);
    await vi.waitFor(() => expect(messages).toHaveLength(1));
  });

  it('closes a client that sends a message with 1003', async () => {
    const { ws, live } = await start();
    const { ws: client, closed } = await connect(ws);

    client.send('hello');

    expect(await closed).toBe(1003);
    await vi.waitFor(() => expect(live.stats().open).toBe(0));
  });

  describe('GET /api/events (polling instead of the socket, MP-163)', () => {
    async function poll(base: string, query: string) {
      const response = await fetch(`${base}/api/events?${query}`);
      return { status: response.status, body: (await response.json()) as unknown, response };
    }

    it('answers the events after the checkpoint as one pixels message, like a resuming socket', async () => {
      const { http } = await start();
      await place(http, 1, 5);
      await place(http, 2, 12);
      await place(http, 3, 5);
      await new Promise((resolve) => setTimeout(resolve, 60));

      const { status, body, response } = await poll(
        http,
        'afterEventId=1&afterTimestamp=1760000000000'
      );
      expect(status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(body).toEqual({
        type: 'pixels',
        pixels: [
          [2, 2, 12],
          [3, 3, 5],
        ],
        eventId: 3,
        timestamp: 1_760_000_000_002,
      });
    });

    it('answers no pixels and the same checkpoint when nothing was sent after it', async () => {
      const { http } = await start();
      await place(http, 1, 5);
      await new Promise((resolve) => setTimeout(resolve, 60));

      expect((await poll(http, 'afterEventId=1&afterTimestamp=1760000000000')).body).toEqual({
        type: 'pixels',
        pixels: [],
        eventId: 1,
        timestamp: 1_760_000_000_000,
      });
      // An empty log has the checkpoint 0/0
      const empty = await start();
      expect((await poll(empty.http, 'afterEventId=0&afterTimestamp=0')).body).toEqual({
        type: 'pixels',
        pixels: [],
        eventId: 0,
        timestamp: 0,
      });
    });

    it('holds back the events of the batch not yet sent: they come with the next poll', async () => {
      const { http } = await start({ batchMs: 200 });
      await place(http, 1, 5);
      await new Promise((resolve) => setTimeout(resolve, 250));
      await place(http, 2, 12);

      expect((await poll(http, 'afterEventId=1&afterTimestamp=1760000000000')).body).toEqual({
        type: 'pixels',
        pixels: [],
        eventId: 1,
        timestamp: 1_760_000_000_000,
      });
      await new Promise((resolve) => setTimeout(resolve, 250));
      expect((await poll(http, 'afterEventId=1&afterTimestamp=1760000000000')).body).toEqual({
        type: 'pixels',
        pixels: [[2, 2, 12]],
        eventId: 2,
        timestamp: 1_760_000_000_001,
      });
    });

    it('answers reset to an unknown checkpoint or one further behind than maxBacklog', async () => {
      const { http } = await start({ maxBacklog: 1 });
      await place(http, 1, 5);
      await place(http, 2, 12);
      await place(http, 3, 5);
      await new Promise((resolve) => setTimeout(resolve, 60));

      expect((await poll(http, 'afterEventId=1&afterTimestamp=1760000000000')).body).toEqual({
        type: 'reset',
      });
      // Event 2 with another time: a database restored from a backup
      expect((await poll(http, 'afterEventId=2&afterTimestamp=1')).body).toEqual({
        type: 'reset',
      });
    });

    it.each([
      '',
      'afterEventId=1',
      'afterEventId=1&afterTimestamp=x',
      'afterEventId=-1&afterTimestamp=0',
    ])('answers 400 without a valid checkpoint (%j)', async (query) => {
      const { http } = await start();
      const { status, body } = await poll(http, query);
      expect(status).toBe(400);
      expect(body).toMatchObject({ success: false });
    });
  });

  it('reports the connections in GET /health', async () => {
    const { http, ws } = await start();
    await connect(ws);
    await connect(ws);

    const health = (await (await fetch(`${http}/health`)).json()) as { WS: unknown };
    expect(health.WS).toEqual({
      open: 2,
      buffered: 0,
      bufferedMemory: 0,
      slowDropped: 0,
      overBudgetDropped: 0,
      terminated: 0,
    });
  });

  it('closes every client with 1001 on shutdown and sends no pending batch', async () => {
    const { http, ws, live } = await start({ batchMs: 500 });
    const { closed, messages } = await connect(ws);

    await place(http, 1, 5);
    live.close();

    expect(await closed).toBe(1001);
    expect(messages).toEqual([]);
  });
});

describe('live server with accounts', () => {
  // Three sessions: user 1 in two browsers, user 2 in one
  const owners: Record<string, { userId: number; session: string }> = {
    'session=a1': { userId: 1, session: 'a1' },
    'session=a2': { userId: 1, session: 'a2' },
    'session=b1': { userId: 2, session: 'b1' },
  };
  const authenticate = (cookie: string | undefined) => owners[cookie ?? ''];

  it('lets only signed-in visitors connect', async () => {
    const { ws } = await start({ authenticate });
    await expect(connect(ws)).rejects.toThrow('401');
    await expect(connect(ws, 'session=unknown')).rejects.toThrow('401');
    const signedIn = await connect(ws, 'session=a1');
    expect(signedIn.ws.readyState).toBe(WebSocket.OPEN);
  });

  it('closes the connections of the sessions that ended, with 4401', async () => {
    const { ws, live } = await start({ authenticate });
    const a1 = await connect(ws, 'session=a1');
    const a2 = await connect(ws, 'session=a2');
    const b1 = await connect(ws, 'session=b1');

    // A sign-out in one browser: only that session
    expect(live.endSessions({ session: 'a1' })).toBe(1);
    expect(await a1.closed).toBe(SIGNED_OUT_CODE);
    expect(a2.ws.readyState).toBe(WebSocket.OPEN);

    // A password change in the browser of a2: the other sessions of the user
    const again = await connect(ws, 'session=a1');
    expect(live.endSessions({ userId: 1, exceptSession: 'a2' })).toBe(1);
    expect(await again.closed).toBe(SIGNED_OUT_CODE);
    expect(a2.ws.readyState).toBe(WebSocket.OPEN);

    // A reset or a block: every session of the user, nobody else's
    expect(live.endSessions({ userId: 1 })).toBe(1);
    expect(await a2.closed).toBe(SIGNED_OUT_CODE);
    expect(b1.ws.readyState).toBe(WebSocket.OPEN);
    expect(live.endSessions({ userId: 99 })).toBe(0);
  });
});
