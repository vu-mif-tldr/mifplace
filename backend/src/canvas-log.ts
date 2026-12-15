import type { CanvasArea, CanvasSize } from '@mifplace/shared';
import * as os from 'node:os';
import type {
  CanvasSnapshotRow,
  EventRow,
  MifDb,
  NewEvent,
  PlacementRules,
  RestoreMoment,
  RestoreOptions,
  RestoredArea,
} from '@mifplace/db';
import { CanvasStore, type CanvasEvent } from './canvas-state.js';
import type { Checkpoint } from './live/protocol.js';

// The canvas in memory and the event log together: the log is the source of truth,
// memory is a copy of it that GET /api/canvas reads.

// Builds the canvas from the whole log. The size is passed in: it is read once at start, so
// this does not ask the database for it. The start uses restoreCanvas, which begins from the
// saved canvas when it can; this is the reference it must always agree with.
export function loadCanvas(mifDb: MifDb, size: CanvasSize): CanvasStore {
  const canvas = new CanvasStore(size);
  replay(mifDb, canvas, 0);
  return canvas;
}

// What restoreCanvas did, for the log of the start and the load test
export interface RestoredCanvas {
  canvas: CanvasStore;
  // The last event of the saved canvas it started from; null when it replayed the whole log
  saved: Checkpoint | null;
  // When that canvas was saved (Unix ms); null without one
  savedAt: number | null;
  // Why the saved canvas was not used; undefined when it was
  skipped?: string;
  // Events applied from the log on top of the saved canvas (or all of them)
  replayed: number;
}

// The canvas at start (MP-166): the saved canvas plus the events after it, so the start does
// not grow with the log. The saved canvas is only a copy of the log: if there is none, or it
// does not match the log or the size, the whole log is replayed as before.
export function restoreCanvas(mifDb: MifDb, size: CanvasSize): RestoredCanvas {
  const saved = mifDb.getCanvasSnapshot();
  const skipped = whySkip(mifDb, size, saved);
  if (skipped !== undefined || !saved) {
    const canvas = new CanvasStore(size);
    return { canvas, saved: null, savedAt: null, skipped, replayed: replay(mifDb, canvas, 0) };
  }
  const checkpoint = { eventId: saved.last_event_id, timestamp: saved.last_event_at };
  const canvas = CanvasStore.fromSaved(size, saved.pixels, checkpoint);
  return {
    canvas,
    saved: checkpoint,
    savedAt: saved.saved_at,
    replayed: replay(mifDb, canvas, checkpoint.eventId),
  };
}

// Why the saved canvas cannot be the start, undefined when it can
function whySkip(
  mifDb: MifDb,
  { width, height }: CanvasSize,
  saved: CanvasSnapshotRow | undefined
): string | undefined {
  if (!saved) return 'no saved canvas';
  // The bytes are Int32Array's, in the machine's order; the format is little-endian
  if (os.endianness() !== 'LE') return 'a big-endian machine cannot read the saved canvas';
  if (saved.width !== width || saved.height !== height) {
    return `the saved canvas is ${saved.width}x${saved.height}, the canvas ${width}x${height}`;
  }
  if (saved.pixels.byteLength !== width * height * 4) {
    return `the saved canvas has ${saved.pixels.byteLength} bytes instead of ${width * height * 4}`;
  }
  // Both the id and its time: a database restored from a backup can give an old id to a new
  // event (ADR-0003), and a log without that event is not the one the canvas was saved from
  const at = mifDb.getEventTimestamp(saved.last_event_id);
  if (at === undefined) return `its last event ${saved.last_event_id} is not in the log`;
  if (at !== saved.last_event_at) {
    return `its last event ${saved.last_event_id} has another time in the log`;
  }
  return undefined;
}

// Applies the events after afterId to the canvas and returns how many
function replay(mifDb: MifDb, canvas: CanvasStore, afterId: number): number {
  let count = 0;
  for (const row of mifDb.iterateEvents(afterId)) {
    canvas.apply(toCanvasEvent(row));
    count += 1;
  }
  return count;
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
