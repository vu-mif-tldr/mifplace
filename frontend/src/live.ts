import { LiveMessageSchema, type PixelsMessage } from '@mifplace/shared';

// The live connection of the page (docs/api.md, section 2): the server sends the pixels other
// people place, the page paints them. Clients send nothing. When the connection drops the page
// connects again by itself, from the last batch it applied, with a growing delay ("Connection
// recovery"). When the socket is refused several times in a row (Cloudflare holds only about
// 1400 sockets from one address, MP-163), the page asks GET /api/events every few seconds
// instead and tries the socket again now and then ("Polling instead of the WebSocket"). The
// socket is created through createSocket and the polls go through poll, so the tests use fakes.

// The last event the page has applied: from the GET /api/canvas snapshot, then from every
// pixels message once it is applied. Both values go into the URL when connecting.
export type Checkpoint = { eventId: number; timestamp: number };

// One pixel to paint: pos as in toPosition, colorId a palette id (negative: unpainted)
export type LivePixel = { pos: number; colorId: number };

// connecting: the first socket is on its way. connected: live. reconnecting: the connection
// dropped, the page waits and tries again; updates are paused meanwhile. polling: the socket
// is refused, the updates come by asking every few seconds.
export type LiveState = 'connecting' | 'connected' | 'reconnecting' | 'polling';

export interface LiveHandlers {
  // Paint these pixels, in order. Throwing leaves the checkpoint where it was.
  onPixels(pixels: LivePixel[]): void;
  // The server cannot resume from the checkpoint: load GET /api/canvas again and connect
  // again with its checkpoint. This connection is closed and does not reconnect.
  onReset(): void;
  // The state changed, for an indicator on the page
  onState?(state: LiveState): void;
  // The server closed the connection because the session ended (close code 4401), or a new
  // connection never opened: the server is down, or it refused a visitor without a session
  // (a browser cannot see which), or a poll failed. The page uses this to check that it still
  // has a session.
  // Not called for a plain drop, such as a restart of the server: then every page would ask
  // at the same moment. Reconnecting goes on either way.
  onRefused?(): void;
  // How many pages are connected now, the page itself included
  onOnline?(count: number): void;
}

// The part of a WebSocket this module uses, so a test can pass a fake
export interface SocketLike {
  addEventListener(type: 'open', listener: () => void): void;
  addEventListener(type: 'message', listener: (event: { data: unknown }) => void): void;
  addEventListener(type: 'close', listener: (event: { code?: number }) => void): void;
  close(): void;
}

// The part of window this module uses: the "online" event, to reconnect at once when the
// browser says the network is back instead of waiting out the delay
export interface OnlineEvents {
  addEventListener(type: 'online', listener: () => void): void;
  removeEventListener(type: 'online', listener: () => void): void;
}

export interface LiveConnection {
  // The checkpoint of the last applied message, what a reconnect resumes from
  readonly checkpoint: Checkpoint;
  readonly state: LiveState;
  // Stops for good: no reconnect, no more handlers
  close(): void;
}

export interface LiveOptions {
  // The WebSocket of the browser unless a test passes a fake
  createSocket?: (url: string) => SocketLike;
  // Where the page is, for the host and the scheme of the socket URL
  location?: { protocol: string; host: string };
  // The first reconnect waits about minDelayMs, every further one twice as long, up to
  // maxDelayMs; a successful connection starts over
  minDelayMs?: number;
  maxDelayMs?: number;
  // Source of the jitter, Math.random unless a test passes its own
  random?: () => number;
  // window, or null to reconnect by the delay only
  online?: OnlineEvents | null;
  // The updates after a checkpoint over HTTP (api.ts, getEvents): a pixels or reset message.
  // Left out, the page never polls and only reconnects.
  poll?: (checkpoint: Checkpoint) => Promise<unknown>;
  // How many sockets in a row must be refused (closed without opening) before the page polls
  refusalsBeforePolling?: number;
  // While polling: about how often to ask, and to try the socket again
  pollMs?: number;
  socketRetryMs?: number;
}

// The close code of a connection whose session ended (docs/api.md, section 2)
export const SIGNED_OUT_CODE = 4401;

export const DEFAULT_MIN_DELAY_MS = 500;
export const DEFAULT_MAX_DELAY_MS = 30_000;
// Three refusals take about 2 to 4 s with the delays above; then a poll every 2 to 4 s (an
// event waits for the next one: p95 under 4 s, within NFR-1's 5 s), and a socket every 30 to
// 60 s to get back to live
export const DEFAULT_REFUSALS_BEFORE_POLLING = 3;
export const DEFAULT_POLL_MS = 4_000;
export const DEFAULT_SOCKET_RETRY_MS = 60_000;

// /api/ws on the host of the page, wss: on https. The checkpoint tells the server where to
// continue; with the snapshot's checkpoint nothing between the snapshot and the socket is lost.
export function liveUrl(
  checkpoint: Checkpoint,
  { protocol, host }: { protocol: string; host: string }
): string {
  const scheme = protocol === 'https:' ? 'wss:' : 'ws:';
  const query = new URLSearchParams({
    afterEventId: String(checkpoint.eventId),
    afterTimestamp: String(checkpoint.timestamp),
  });
  return `${scheme}//${host}/api/ws?${query}`;
}

// What a pixels message changes for a page at `checkpoint`: the entries newer than the
// checkpoint, in order (a batch is one message for every client and may repeat events the page
// already has), and the checkpoint to save once they are all applied. A message entirely in the
// past leaves the checkpoint where it is.
export function applyPixels(
  message: PixelsMessage,
  checkpoint: Checkpoint
): { pixels: LivePixel[]; checkpoint: Checkpoint } {
  const pixels = message.pixels
    .filter(([eventId]) => eventId > checkpoint.eventId)
    .map(([, pos, colorId]) => ({ pos, colorId }));
  const next =
    message.eventId > checkpoint.eventId
      ? { eventId: message.eventId, timestamp: message.timestamp }
      : checkpoint;
  return { pixels, checkpoint: next };
}

// How long to wait before reconnect number `attempt` (0 for the first): minDelayMs doubled
// every attempt up to maxDelayMs, and between half and all of that at random, so pages that
// lost the same server do not all come back in the same instant.
export function reconnectDelay(
  attempt: number,
  minDelayMs: number,
  maxDelayMs: number,
  random: () => number = Math.random
): number {
  const base = Math.min(maxDelayMs, minDelayMs * 2 ** attempt);
  return Math.round(base / 2 + random() * (base / 2));
}

// Opens the socket from the checkpoint, dispatches its messages to the handlers and reconnects
// after a drop. A message that is not JSON or not a known message is ignored (docs/api.md:
// the client ignores what it does not know), with a warning in the console.
export function connectLive(
  checkpoint: Checkpoint,
  handlers: LiveHandlers,
  {
    createSocket = (url) => new WebSocket(url),
    location = window.location,
    minDelayMs = DEFAULT_MIN_DELAY_MS,
    maxDelayMs = DEFAULT_MAX_DELAY_MS,
    random = Math.random,
    online = typeof window === 'undefined' ? null : window,
    poll,
    refusalsBeforePolling = DEFAULT_REFUSALS_BEFORE_POLLING,
    pollMs = DEFAULT_POLL_MS,
    socketRetryMs = DEFAULT_SOCKET_RETRY_MS,
  }: LiveOptions = {}
): LiveConnection {
  let current = checkpoint;
  let state: LiveState = 'connecting';
  // After close() or a reset: no reconnect, no handlers
  let stopped = false;
  // How many reconnects failed in a row, for the delay
  let attempt = 0;
  let socket: SocketLike | undefined;
  // The next socket
  let timer: ReturnType<typeof setTimeout> | undefined;
  // How many sockets in a row closed without opening, for the switch to polling
  let refusals = 0;
  // Polling: the next poll, and how many polls failed in a row, for its delay
  let polling = false;
  let pollTimer: ReturnType<typeof setTimeout> | undefined;
  let pollFailures = 0;

  // Between half and all of ms, like the reconnect delay
  const jittered = (ms: number) => reconnectDelay(0, ms, ms, random);

  // Reported only when it changes: a second failed attempt is still "reconnecting"
  function setState(next: LiveState) {
    if (state === next) return;
    state = next;
    handlers.onState?.(next);
  }

  function onMessage({ data }: { data: unknown }) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(String(data));
    } catch {
      parsed = undefined;
    }
    dispatch(parsed, data);
  }

  // A message from the socket or a poll. `raw` is what the console shows if it is not one.
  function dispatch(parsed: unknown, raw: unknown = parsed) {
    const message = LiveMessageSchema.safeParse(parsed);
    if (!message.success) {
      console.warn('Ignored a live message the page does not understand:', raw);
      return;
    }
    if (message.data.type === 'online') {
      handlers.onOnline?.(message.data.count);
      return;
    }
    if (message.data.type === 'reset') {
      // The server closes the connection after a reset too; stopping here first means its
      // close does not start a reconnect on top of the new snapshot
      stop();
      handlers.onReset();
      return;
    }
    const applied = applyPixels(message.data, current);
    handlers.onPixels(applied.pixels);
    // Only after the whole batch is applied, so a failed paint is retried from this checkpoint
    current = applied.checkpoint;
  }

  function open() {
    const opened = (socket = createSocket(liveUrl(current, location)));
    // Did the server let this socket in?
    let accepted = false;
    opened.addEventListener('open', () => {
      if (stopped || opened !== socket) return;
      accepted = true;
      attempt = 0;
      refusals = 0;
      // Back to live: the socket catches up from the checkpoint, a poll on its way is ignored
      stopPolling();
      setState('connected');
    });
    opened.addEventListener('message', (event) => {
      if (!stopped && opened === socket) onMessage(event);
    });
    opened.addEventListener('close', (event) => {
      // Only the current socket counts; one closed by stop() or replaced is not a drop
      if (stopped || opened !== socket) return;
      socket = undefined;
      refusals = accepted ? 0 : refusals + 1;
      // A try of the socket while polling: the polls go on, they also find a lost session
      if (polling) {
        timer = setTimeout(reconnect, jittered(socketRetryMs));
        return;
      }
      if (!accepted || event?.code === SIGNED_OUT_CODE) handlers.onRefused?.();
      if (poll && refusals >= refusalsBeforePolling) {
        startPolling();
        timer = setTimeout(reconnect, jittered(socketRetryMs));
        return;
      }
      setState('reconnecting');
      timer = setTimeout(reconnect, reconnectDelay(attempt++, minDelayMs, maxDelayMs, random));
    });
  }

  // The first poll goes at once: the page has had no updates since the socket dropped
  function startPolling() {
    polling = true;
    pollFailures = 0;
    setState('polling');
    void pollOnce();
  }

  function stopPolling() {
    polling = false;
    clearTimeout(pollTimer);
    pollTimer = undefined;
  }

  async function pollOnce() {
    pollTimer = undefined;
    let message: unknown;
    try {
      message = await poll!(current);
    } catch {
      if (stopped || !polling) return;
      // No answer, a 401, a 429 or a 5xx: the page checks its session, the next poll waits longer
      handlers.onRefused?.();
      pollTimer = setTimeout(
        () => void pollOnce(),
        reconnectDelay(pollFailures++, pollMs, maxDelayMs, random)
      );
      return;
    }
    // Stopped, or the socket is back meanwhile: it catches up by itself
    if (stopped || !polling) return;
    pollFailures = 0;
    // Before the message, so a paint that throws does not end the polling (a reset stops it)
    pollTimer = setTimeout(() => void pollOnce(), jittered(pollMs));
    try {
      dispatch(message);
    } catch (error) {
      console.error('A polled live message could not be applied:', error);
    }
  }

  function reconnect() {
    timer = undefined;
    open();
  }

  // The network is back: do not wait out the delay if one is running. While polling, ask now.
  function onOnline() {
    if (stopped) return;
    if (polling) {
      if (pollTimer === undefined) return; // a poll is on its way
      clearTimeout(pollTimer);
      void pollOnce();
      return;
    }
    if (timer === undefined) return;
    clearTimeout(timer);
    reconnect();
  }

  function stop() {
    if (stopped) return;
    stopped = true;
    clearTimeout(timer);
    timer = undefined;
    stopPolling();
    online?.removeEventListener('online', onOnline);
    socket?.close();
    socket = undefined;
  }

  online?.addEventListener('online', onOnline);
  handlers.onState?.(state);
  open();

  return {
    get checkpoint() {
      return current;
    },
    get state() {
      return state;
    },
    close: stop,
  };
}
