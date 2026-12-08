import type { CanvasSize } from '@mifplace/shared';
import type { EventRow, MifDb, NewEvent } from '@mifplace/db';
import { CanvasStore, type CanvasEvent } from './canvas-state.js';

// The canvas in memory and the event log together: the log is the source of truth,
// memory is a copy of it that GET /api/canvas reads.

// Builds the canvas from the whole log, once at start. The size is passed in:
// it is read once at start, so this does not ask the database for it.
export function loadCanvas(mifDb: MifDb, size: CanvasSize): CanvasStore {
  const canvas = new CanvasStore(size);
  for (const row of mifDb.iterateEvents(0)) canvas.apply(toCanvasEvent(row));
  return canvas;
}

// Saves a new pixel and returns it as stored: with its event id and the one timestamp that
// went into the log, into memory and to the live stream. The database goes first: if the insert
// throws, memory is not changed and still matches the log. There is no rollback the other
// way: the log is append-only, and apply cannot fail for a position already on the canvas;
// if it ever did, memory would be rebuilt from the log at the next start.
// With a cooldown (milliseconds) a pixel of a user still cooling down throws CooldownError
// from the database, before anything is written or applied.
// A repeated request id (MP-71) writes nothing: the event of the first request comes back
// with repeated = true and memory is left alone, it has that event already.
export function placePixel(
  mifDb: MifDb,
  canvas: CanvasStore,
  event: NewEvent,
  now: number,
  cooldownMs: number = 0
): { event: CanvasEvent; repeated: boolean } {
  const { id, timestamp, repeated } = mifDb.appendEventOnce(event, now, cooldownMs);
  const placed = toCanvasEvent({ ...event, id, timestamp });
  if (!repeated) canvas.apply(placed);
  return { event: placed, repeated };
}

// POST /api/pixels saves a pixel with this (AppConfig.appendEvent): the log, memory and the
// live stream get the same event with the same timestamp, in one synchronous step, so nothing
// can read memory or connect between the three. A pixel within the cooldown throws
// (CooldownError) before any of them changes. A repeat of a placed request (same request id,
// MP-71) changes none of them and is not sent again: the pages have that pixel already.
// It has no clock of its own: the time comes with each call from the app (AppConfig.appendEvent),
// which answers the request from the same instant.
export function pixelPlacer(
  mifDb: MifDb,
  canvas: CanvasStore,
  publish: (event: CanvasEvent) => void
): (event: NewEvent, cooldownMs: number, now: number) => number {
  return (event, cooldownMs, now) => {
    const placed = placePixel(mifDb, canvas, event, now, cooldownMs);
    if (!placed.repeated) publish(placed.event);
    return placed.event.eventId;
  };
}

function toCanvasEvent(row: EventRow): CanvasEvent {
  return { eventId: row.id, pos: row.position, colorId: row.color_id, timestamp: row.timestamp };
}
