import type { CanvasArea, CanvasSize } from '@mifplace/shared';
import type {
  EventRow,
  MifDb,
  NewEvent,
  PlacementRules,
  RestoreMoment,
  RestoreOptions,
  RestoredArea,
} from '@mifplace/db';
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
// The rules (PlacementRules) are checked by the database before anything is written or
// applied: a pixel inside a locked area throws LockedError, one of a user still cooling down
// CooldownError.
// A repeated request id (MP-71) writes nothing: the event of the first request comes back
// with repeated = true and memory is left alone, it has that event already.
export function placePixel(
  mifDb: MifDb,
  canvas: CanvasStore,
  event: NewEvent,
  now: number,
  rules: PlacementRules = {}
): { event: CanvasEvent; repeated: boolean } {
  const { id, timestamp, repeated } = mifDb.appendEventOnce(event, now, rules);
  const placed = toCanvasEvent({ ...event, id, timestamp });
  if (!repeated) canvas.apply(placed);
  return { event: placed, repeated };
}

// POST /api/pixels saves a pixel with this (AppConfig.appendEvent): the log, memory and the
// live stream get the same event with the same timestamp, in one synchronous step, so nothing
// can read memory or connect between the three. A pixel in a locked area or within the
// cooldown throws (LockedError, CooldownError) before any of them changes. A repeat of a placed request (same request id,
// MP-71) changes none of them and is not sent again: the pages have that pixel already.
// It has no clock of its own: the time comes with each call from the app (AppConfig.appendEvent),
// which answers the request from the same instant.
export function pixelPlacer(
  mifDb: MifDb,
  canvas: CanvasStore,
  publish: (event: CanvasEvent) => void
): (event: NewEvent, rules: PlacementRules, now: number) => number {
  return (event, rules, now) => {
    const placed = placePixel(mifDb, canvas, event, now, rules);
    if (!placed.repeated) publish(placed.event);
    return placed.event.eventId;
  };
}

// POST /api/admin/restore puts an area back with this (AppConfig.restoreArea): the database
// writes the changed cells as new events in one transaction (MifDb.restoreArea), then memory
// and the live stream get every one of them, in the same synchronous step as placePixel. The
// live stream sends whatever is published within one batch interval as one message, so the
// pages get the whole area at once. If the database throws, nothing changes anywhere.
export function areaRestorer(
  mifDb: MifDb,
  canvas: CanvasStore,
  publish: (event: CanvasEvent) => void
): (
  adminId: number,
  area: CanvasArea,
  moment: RestoreMoment,
  options: RestoreOptions,
  now: number
) => RestoredArea {
  return (adminId, area, moment, options, now) => {
    // A dry run writes nothing, so there is nothing to apply or send
    const restored = mifDb.restoreArea(adminId, area, moment, options, now);
    for (const row of restored.events) {
      const event = toCanvasEvent(row);
      canvas.apply(event);
      publish(event);
    }
    return restored;
  };
}

function toCanvasEvent(row: EventRow): CanvasEvent {
  return { eventId: row.id, pos: row.position, colorId: row.color_id, timestamp: row.timestamp };
}
