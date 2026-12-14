import {
  CanvasSizeSchema,
  CanvasStateSchema,
  CooldownErrorResponseSchema,
  CooldownResponseSchema,
  HistoryPageSchema,
  LiveMessageSchema,
  LockedErrorResponseSchema,
  PaletteSchema,
  PlacePixelResponseSchema,
  zodErrorMessage,
  type CanvasArea,
  type CanvasSize,
  type CanvasState,
  type CooldownState,
  type HistoryPage,
  type LiveMessage,
  type PaletteColor,
  type PlacePixelRequest,
  type PlacePixelResponse,
} from '@mifplace/shared';
import { authFetch } from './auth';

// TypeScript types are not checked at runtime, so every response is checked with the schema
// of its type from @mifplace/shared before it is used.

// The server answered 401: there is no session any more (it expired, the user signed out in
// another tab, the account was blocked). The page then shows the sign-in screens.
export class SignedOutError extends Error {
  constructor() {
    super('Not signed in');
  }
}

// The server refused the pixel because the user placed one less than the cooldown ago (FR-8).
// retryAfterMs is how long is left from the moment of the answer; state is the whole cooldown
// of the answer (its length and when the next pixel is accepted). Without a state, as in tests,
// it is the wait alone.
export class CooldownError extends Error {
  readonly state: CooldownState;

  constructor(
    readonly retryAfterMs: number,
    state?: CooldownState
  ) {
    super(`Cooldown: ${retryAfterMs} ms left`);
    this.state = state ?? {
      cooldownMs: retryAfterMs,
      nextPlacementAt: Date.now() + retryAfterMs,
      retryAfterMs,
    };
  }
}

// The server refused the pixel because an administrator locked the area it is in (FR-17).
// Waiting does not help, so the page says why instead of retrying.
export class LockedError extends Error {
  constructor(readonly area: CanvasArea) {
    super('The area is locked');
  }
}

// GET /api/history answered 409: the log has no event with the checkpoint asked from, so the
// pages read so far are not this log (a backup was restored). Read it again from the start.
export class HistoryChangedError extends Error {
  constructor() {
    super('The history changed');
  }
}

// Throws unless the request succeeded: SignedOutError for 401, an Error with `message` else
function check(response: Response, message: string): void {
  if (response.status === 401) throw new SignedOutError();
  if (!response.ok) throw new Error(message);
}

// Get the color palette from the server
export async function getPalette(): Promise<PaletteColor[]> {
  const response = await authFetch('/api/palette');
  check(response, 'Could not load the palette');
  const palette = PaletteSchema.safeParse(await response.json());
  if (!palette.success) {
    throw new Error(`The palette from the server is invalid: ${zodErrorMessage(palette.error)}`);
  }
  return palette.data;
}

// Get the canvas size from the server. It does not change, so it is loaded once.
export async function getCanvasSize(): Promise<CanvasSize> {
  const response = await authFetch('/api/canvas/size');
  check(response, 'Could not load the canvas size');
  const size = CanvasSizeSchema.safeParse(await response.json());
  if (!size.success) {
    throw new Error(`The canvas size from the server is invalid: ${zodErrorMessage(size.error)}`);
  }
  return size.data;
}

// Get all painted pixels of the canvas from the server
export async function getCanvas(): Promise<CanvasState> {
  const response = await authFetch('/api/canvas');
  check(response, 'Could not load the canvas');
  const state = CanvasStateSchema.safeParse(await response.json());
  if (!state.success) {
    throw new Error(`The canvas from the server is invalid: ${zodErrorMessage(state.error)}`);
  }
  return state.data;
}

// The live updates after a checkpoint, for a page whose WebSocket is refused (MP-163, live.ts):
// a pixels message (no pixels when nothing is new) or a reset, as the socket would send them
export async function getEvents(after: {
  eventId: number;
  timestamp: number;
}): Promise<LiveMessage> {
  const query = new URLSearchParams({
    afterEventId: String(after.eventId),
    afterTimestamp: String(after.timestamp),
  });
  const response = await authFetch(`/api/events?${query}`);
  check(response, 'Could not load the live updates');
  const message = LiveMessageSchema.safeParse(await response.json());
  if (!message.success) {
    throw new Error(`The live updates are invalid: ${zodErrorMessage(message.error)}`);
  }
  return message.data;
}

// One page of the canvas history after a checkpoint (0/0: the start), for the History mode
// (MP-49): at most 50 000 events as columns (docs/api.md, "History: GET /api/history")
export async function getHistory(after: {
  eventId: number;
  timestamp: number;
}): Promise<HistoryPage> {
  const query = new URLSearchParams({
    afterEventId: String(after.eventId),
    afterTimestamp: String(after.timestamp),
  });
  const response = await authFetch(`/api/history?${query}`);
  if (response.status === 409) throw new HistoryChangedError();
  check(response, 'Could not load the history');
  const page = HistoryPageSchema.safeParse(await response.json());
  if (!page.success) {
    throw new Error(`The history from the server is invalid: ${zodErrorMessage(page.error)}`);
  }
  return page.data;
}

// The cooldown of the signed-in user now (FR-10): read when the page opens or comes back, so
// the countdown survives a reload. retryAfterMs is the wait from the moment of the answer.
export async function getCooldown(): Promise<CooldownState> {
  const response = await authFetch('/api/cooldown');
  check(response, 'Could not load the cooldown');
  const body = CooldownResponseSchema.safeParse(await response.json());
  if (!body.success) {
    throw new Error(`The cooldown from the server is invalid: ${zodErrorMessage(body.error)}`);
  }
  const { cooldownMs, nextPlacementAt, retryAfterMs } = body.data;
  return { cooldownMs, nextPlacementAt, retryAfterMs };
}

// How long placePixel waits before each retry: two retries, then it gives up
export const PLACE_PIXEL_RETRY_DELAYS_MS: readonly number[] = [500, 1500];

// The id of one placement, sent again with each of its retries (MP-71). crypto.randomUUID exists
// only on HTTPS and localhost; a phone on the dev server's network address has
// getRandomValues alone.
function newRequestId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, '0')
  ).join('');
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// Save one pixel on the server (pos = toPosition(size, x, y), colorIndex = palette color id) and
// return the answer: the event id and the cooldown that starts with it.
// When no answer comes (the network failed) or the server failed (5xx, also a restart behind the
// proxy), the same request goes again, with the same request id: if the first one was placed
// after all, the server answers with that pixel instead of placing a second one or refusing it
// for the cooldown (docs/api.md). Any other answer (4xx) is final.
export async function placePixel(pos: number, colorIndex: number): Promise<PlacePixelResponse> {
  const body = JSON.stringify({
    pos,
    colorIndex,
    requestId: newRequestId(),
  } satisfies PlacePixelRequest);
  for (let attempt = 0; ; attempt += 1) {
    // undefined: this is the last try
    const delay: number | undefined = PLACE_PIXEL_RETRY_DELAYS_MS[attempt];
    let response: Response;
    try {
      response = await authFetch('/api/pixels', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body,
      });
    } catch (error) {
      if (delay === undefined) throw error;
      await wait(delay);
      continue;
    }
    if (response.status >= 500 && delay !== undefined) {
      await wait(delay);
      continue;
    }
    return placedOrThrow(response);
  }
}

async function placedOrThrow(response: Response): Promise<PlacePixelResponse> {
  // A 429 is either the cooldown (with its code) or the per-IP or per-user limit (without);
  // only the first says how long to wait
  if (response.status === 429) {
    const body = CooldownErrorResponseSchema.safeParse(await response.json().catch(() => null));
    if (body.success) {
      const { cooldownMs, nextPlacementAt, retryAfterMs } = body.data;
      throw new CooldownError(retryAfterMs, { cooldownMs, nextPlacementAt, retryAfterMs });
    }
  }
  if (response.status === 423) {
    const body = LockedErrorResponseSchema.safeParse(await response.json().catch(() => null));
    if (body.success) throw new LockedError(body.data.area);
  }
  check(response, 'Could not place the pixel');
  const placed = PlacePixelResponseSchema.safeParse(await response.json());
  if (!placed.success) {
    throw new Error(`The answer to the pixel is invalid: ${zodErrorMessage(placed.error)}`);
  }
  return placed.data;
}
