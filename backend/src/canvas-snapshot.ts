import type { CanvasSnapshotRow } from '@mifplace/db';
import type { CanvasStore } from './canvas-state.js';
import { wholeNumber } from './env-number.js';
import type { Checkpoint } from './live/protocol.js';

// Saving the canvas now and then (MP-166), so the next start replays only the events after it
// (restoreCanvas in canvas-log.ts). The server is the only writer of the database (ADR-0005),
// so it saves from memory, which matches the log up to its checkpoint at every moment between
// two synchronous steps.

export const DEFAULT_CANVAS_SNAPSHOT_EVENTS = 10_000;
export const DEFAULT_CANVAS_SNAPSHOT_SECONDS = 300;
// setInterval cannot wait longer than about 24 days; a day is plenty
const MAX_CANVAS_SNAPSHOT_SECONDS = 86_400;

export interface CanvasSnapshotOptions {
  // Save after this many new events; 0: never by count
  everyEvents: number;
  // Save this often if anything changed, in milliseconds; 0: never by time
  everyMs: number;
}

// CANVAS_SNAPSHOT_EVENTS and CANVAS_SNAPSHOT_SECONDS: whole numbers, 0 turns that trigger off.
// The canvas is also saved at start (after replaying anything) and at shutdown, whatever these
// say. Anything that is not a whole number stops the server at start.
export function canvasSnapshotOptionsFromEnv(
  env: NodeJS.ProcessEnv = process.env
): CanvasSnapshotOptions {
  return {
    everyEvents: wholeNumber(env, 'CANVAS_SNAPSHOT_EVENTS', DEFAULT_CANVAS_SNAPSHOT_EVENTS),
    everyMs:
      wholeNumber(
        env,
        'CANVAS_SNAPSHOT_SECONDS',
        DEFAULT_CANVAS_SNAPSHOT_SECONDS,
        MAX_CANVAS_SNAPSHOT_SECONDS
      ) * 1000,
  };
}

// What the saver needs from the database (MifDb implements it)
export interface CanvasSnapshotStore {
  saveCanvasSnapshot(snapshot: CanvasSnapshotRow): void;
}

export class CanvasSaver {
  private saved: Checkpoint;
  private sinceSave = 0;
  private timer: NodeJS.Timeout | undefined;

  // saved: the checkpoint of the canvas already in the database (the one the start used), so
  // an unchanged canvas is not written again; { eventId: 0, timestamp: 0 } if none
  constructor(
    private readonly store: CanvasSnapshotStore,
    private readonly canvas: CanvasStore,
    private readonly options: CanvasSnapshotOptions,
    saved: Checkpoint,
    private readonly clock: () => number = Date.now
  ) {
    this.saved = { ...saved };
  }

  // The last saved checkpoint
  get savedCheckpoint(): Checkpoint {
    return this.saved;
  }

  // Called after every event applied to the canvas. Saves at once when the count is reached:
  // in the same synchronous step as the apply, so nothing comes between.
  noteEvent(): void {
    this.sinceSave += 1;
    if (this.options.everyEvents > 0 && this.sinceSave >= this.options.everyEvents) this.save();
  }

  // Starts the timer. It does not keep the process alive.
  start(): void {
    if (this.options.everyMs === 0 || this.timer) return;
    this.timer = setInterval(() => this.save(), this.options.everyMs);
    this.timer.unref();
  }

  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  // Writes the canvas if it changed since the last save. True if it wrote; false if there was
  // nothing new (or nothing at all: an empty log) or the database refused. A failed save is
  // logged and changes nothing else: the old saved canvas or the log is still there, the next
  // start just replays more.
  save(): boolean {
    const { eventId, timestamp } = this.canvas.checkpoint;
    this.sinceSave = 0;
    if (eventId === 0) return false;
    if (eventId === this.saved.eventId && timestamp === this.saved.timestamp) return false;
    try {
      this.store.saveCanvasSnapshot({
        last_event_id: eventId,
        last_event_at: timestamp,
        width: this.canvas.size.width,
        height: this.canvas.size.height,
        pixels: this.canvas.pixelBytes(),
        saved_at: this.clock(),
      });
    } catch (error) {
      console.error(`Cannot save the canvas at event ${eventId}: ${(error as Error).message}`);
      return false;
    }
    this.saved = { eventId, timestamp };
    return true;
  }
}
