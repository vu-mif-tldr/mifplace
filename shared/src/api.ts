import { z } from 'zod';

// The API (see docs/api.md), HTTP and the WebSocket messages, as zod schemas. Each type is
// inferred from its schema, so the TypeScript type and the run-time check cannot drift apart:
// the backend checks requests and the frontend checks responses and live messages with the
// same definitions.

// What GET /api/canvas/size returns. The size does not change while the server runs,
// so the frontend asks for it once and keeps it.
export const CanvasSizeSchema = z.object({
  width: z.int().positive(),
  height: z.int().positive(),
});
export type CanvasSize = z.infer<typeof CanvasSizeSchema>;

// What GET /api/canvas returns: the snapshot of the whole canvas.
// pixels is the color id of every cell, index = pos (see position.ts), so its length is
// width * height; a negative colorId is an unpainted cell. The length cannot be checked
// here, the size is a separate response.
// eventId and timestamp are the last event in the snapshot (both 0 for an empty log):
// the checkpoint /api/ws resumes from.
export const CanvasStateSchema = z.object({
  pixels: z.array(z.int()),
  eventId: z.int().nonnegative(),
  timestamp: z.int().nonnegative(),
});
export type CanvasState = z.infer<typeof CanvasStateSchema>;

// One color from GET /api/palette. id is the color id the server uses, not an index in the list
export const PaletteColorSchema = z.object({
  id: z.int().nonnegative(),
  color: z.string().regex(/^#[0-9a-f]{6}$/i, 'color must be #rrggbb'),
});
export type PaletteColor = z.infer<typeof PaletteColorSchema>;

// The whole GET /api/palette response: at least one color, ids are unique
export const PaletteSchema = z
  .array(PaletteColorSchema)
  .min(1)
  .refine((palette) => new Set(palette.map(({ id }) => id)).size === palette.length, {
    error: 'palette color ids must be unique',
  });

// The id a client gives one placement and sends again with every retry of it (MP-71): the
// server answers a repeat with the pixel of the first request. Any string of 16 to 64 letters,
// digits, "-" and "_"; a UUID (crypto.randomUUID()) is what the page sends.
export const RequestIdSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{16,64}$/, 'requestId must be 16 to 64 letters, digits, - or _');

// Body of POST /api/pixels (pos = position = y * width + x, see toPosition; colorIndex = palette color id).
// Only the shape is checked here: whether the position is on the canvas is positionSchema.
// requestId is optional: without it every request is a new pixel (scripts, older pages).
export const PlacePixelRequestSchema = z.object({
  pos: z.int(),
  colorIndex: z.int(),
  requestId: RequestIdSchema.optional(),
});
export type PlacePixelRequest = z.infer<typeof PlacePixelRequestSchema>;

// The cooldown of the signed-in user (FR-8, FR-10): how long one waits after a pixel and when
// the next one is accepted. Every answer about placing carries it: GET /api/cooldown (after a
// reload), the 201 and the cooldown 429 of POST /api/pixels.
export const CooldownStateSchema = z.object({
  // The length of the cooldown for this user now, in milliseconds (for a progress bar). 0: none,
  // because the user is an administrator (FR-14) or the cooldown is off.
  cooldownMs: z.int().nonnegative(),
  // When the next pixel is accepted, Unix milliseconds by the server's clock; null: now
  nextPlacementAt: z.int().nonnegative().nullable(),
  // The same as a wait from the moment of the answer, so a client with a wrong clock can count
  // down too; 0: now
  retryAfterMs: z.int().nonnegative(),
});
export type CooldownState = z.infer<typeof CooldownStateSchema>;

// 200 response of GET /api/cooldown
export const CooldownResponseSchema = CooldownStateSchema.extend({
  success: z.literal(true),
});
export type CooldownResponse = z.infer<typeof CooldownResponseSchema>;

// 201 response of POST /api/pixels: the event id and the cooldown that starts with it
export const PlacePixelResponseSchema = CooldownStateSchema.extend({
  success: z.literal(true),
  eventId: z.int(),
});
export type PlacePixelResponse = z.infer<typeof PlacePixelResponseSchema>;

// One page of GET /api/history (MP-111): the events after a checkpoint, in log order, as three
// columns of the same length rather than one entry per event, which would repeat the keys or
// brackets a hundred thousand times. Event i is positions[i] painted colorIds[i] at the time of
// event i - 1 plus timeDeltas[i]; event -1 is the checkpoint of the request. A delta can be
// negative: the log is ordered by id, and a server clock that went back gives an older time.
// The history does not say who placed a pixel (NFR-11).
// eventId and timestamp: the last event of the page, the checkpoint of the next request (the
// request's own when the page is empty). lastEventId: the newest event in the log when the
// page was read; the history has more while eventId is below it.
export const HistoryPageSchema = z
  .object({
    positions: z.array(z.int().nonnegative()),
    colorIds: z.array(z.int().nonnegative()),
    timeDeltas: z.array(z.int()),
    eventId: z.int().nonnegative(),
    timestamp: z.int().nonnegative(),
    lastEventId: z.int().nonnegative(),
  })
  .refine(
    (page) =>
      page.colorIds.length === page.positions.length &&
      page.timeDeltas.length === page.positions.length,
    { message: 'positions, colorIds and timeDeltas must have the same length' }
  );
export type HistoryPage = z.infer<typeof HistoryPageSchema>;

// The messages of the WebSocket /api/ws (docs/api.md, section 2), server to client only.
// The backend encodes them in backend/src/live/protocol.ts, the frontend checks what it
// receives with these schemas, like the HTTP responses.

// One entry of a pixels message: [eventId, pos, colorId]
export const PixelEntrySchema = z.tuple([z.int().nonnegative(), z.int().nonnegative(), z.int()]);

// Pixels placed since the last message (live) or since the client's checkpoint (catch-up).
// eventId and timestamp are the checkpoint the client saves once it has applied them all.
export const PixelsMessageSchema = z.object({
  type: z.literal('pixels'),
  pixels: z.array(PixelEntrySchema),
  eventId: z.int().nonnegative(),
  timestamp: z.int().nonnegative(),
});
export type PixelsMessage = z.infer<typeof PixelsMessageSchema>;

// The client cannot resume from its checkpoint: new snapshot, then connect again
export const ResetMessageSchema = z.object({ type: z.literal('reset') });
export type ResetMessage = z.infer<typeof ResetMessageSchema>;

// How many pages have the live connection open now: on connect, then when it changes
export const OnlineMessageSchema = z.object({
  type: z.literal('online'),
  count: z.int().nonnegative(),
});
export type OnlineMessage = z.infer<typeof OnlineMessageSchema>;

export const LiveMessageSchema = z.discriminatedUnion('type', [
  PixelsMessageSchema,
  ResetMessageSchema,
  OnlineMessageSchema,
]);
export type LiveMessage = z.infer<typeof LiveMessageSchema>;

// Body of every API error response
export const ErrorResponseSchema = z.object({
  success: z.literal(false),
  error: z.string(),
});
export type ErrorResponse = z.infer<typeof ErrorResponseSchema>;

// 429 of POST /api/pixels while the user's cooldown runs. The per-IP rate limit answers 429 as
// well, but without a code: the code tells the two apart.
export const CooldownErrorResponseSchema = ErrorResponseSchema.extend({
  code: z.literal('cooldown'),
  ...CooldownStateSchema.shape,
  nextPlacementAt: z.int().nonnegative(),
  retryAfterMs: z.int().positive(),
});
export type CooldownErrorResponse = z.infer<typeof CooldownErrorResponseSchema>;

// 422 of POST /api/pixels: the requestId was sent before with another pos or colorIndex. A
// retry must repeat the request as it was; a new pixel needs a new id (MP-71).
export const RequestIdReusedResponseSchema = ErrorResponseSchema.extend({
  code: z.literal('request_id_reused'),
});
export type RequestIdReusedResponse = z.infer<typeof RequestIdReusedResponseSchema>;

// 409 of GET /api/history: the log has no event with the checkpoint's id and time, so the pages
// read so far may not belong to this log (a backup was restored, ADR-0003). Start again at 0.
export const HistoryChangedResponseSchema = ErrorResponseSchema.extend({
  code: z.literal('history_changed'),
});
export type HistoryChangedResponse = z.infer<typeof HistoryChangedResponseSchema>;

// A rectangle of cells: x0..x1 and y0..y1, both ends included, so one cell is x0 = x1, y0 = y1.
// The corners must be in order; whether they are on the canvas is checked against its size
// where the size is known (the backend).
const areaCorners = {
  x0: z.int().nonnegative(),
  y0: z.int().nonnegative(),
  x1: z.int().nonnegative(),
  y1: z.int().nonnegative(),
};
const cornersInOrder = (area: { x0: number; y0: number; x1: number; y1: number }) =>
  area.x0 <= area.x1 && area.y0 <= area.y1;
const cornersMessage = { message: 'x0 must not be greater than x1, nor y0 greater than y1' };
// An area in an answer: a key added later does not break a page loaded before it
export const CanvasAreaSchema = z.object(areaCorners).refine(cornersInOrder, cornersMessage);
export type CanvasArea = z.infer<typeof CanvasAreaSchema>;
// An area in a request: strict, so a stray key (a dryRun inside the area) is a 400, never ignored
export const CanvasAreaRequestSchema = z
  .strictObject(areaCorners)
  .refine(cornersInOrder, cornersMessage);

// How many cells an area has
export function areaCells(area: CanvasArea): number {
  return (area.x1 - area.x0 + 1) * (area.y1 - area.y0 + 1);
}

// 423 of POST /api/pixels: the cell is inside an area an administrator locked (FR-17). Only
// administrators place there until it is unlocked; waiting does not help.
export const LockedErrorResponseSchema = ErrorResponseSchema.extend({
  code: z.literal('locked'),
  // The locked area the cell is in
  area: CanvasAreaSchema,
});
export type LockedErrorResponse = z.infer<typeof LockedErrorResponseSchema>;

// A failed check as one line for an error response or an MCP tool result,
// e.g. "x: x must be less than canvas width (128)". Issues are joined with "; ".
export function zodErrorMessage(error: z.ZodError): string {
  return error.issues
    .map((issue) => (issue.path.length > 0 ? `${issue.path.join('.')}: ` : '') + issue.message)
    .join('; ');
}
