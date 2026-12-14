import { gzipSync } from 'node:zlib';
import type { CanvasSize, CanvasState } from '@mifplace/shared';
import type { Checkpoint, PixelEvent } from './live/protocol.js';

// The color id of a cell nobody has painted (docs/api.md: any negative id is unpainted)
export const UNPAINTED = -1;

// An event of the log as the canvas needs it
export type CanvasEvent = PixelEvent & { timestamp: number };

// The body of GET /api/canvas, ready to send: the snapshot as JSON and the same bytes gzipped.
// eventId is its checkpoint, the last event the bytes contain.
export interface SerializedCanvas {
  eventId: number;
  json: Buffer;
  gzip: Buffer;
}

// Level 4 is about 6 times faster than zlib's default 6 on the 128 x 128 snapshot and only about
// 5 % larger (11.4 KiB instead of 10.8 KiB): the cost is paid once per change, but in the event loop.
const GZIP_LEVEL = 4;

// Turns a snapshot into the bytes GET /api/canvas sends (MP-165)
export function serializeCanvas(state: CanvasState): SerializedCanvas {
  const json = Buffer.from(JSON.stringify(state));
  return { eventId: state.eventId, json, gzip: gzipSync(json, { level: GZIP_LEVEL }) };
}

// The canvas kept in memory, so GET /api/canvas does not read the event log.
// It knows nothing about the database: canvas-log.ts fills it from the log at start
// and applies every new event after it is saved.
export class CanvasStore {
  // The color id of every cell, index = pos: 4 bytes per cell, unlike a JS array
  private readonly pixels: Int32Array;
  // The last applied event, both 0 for an empty log
  private last: Checkpoint = { eventId: 0, timestamp: 0 };
  // The snapshot as sent, built on the first request after a change and dropped by the next
  // change (MP-165): 2000 pages loading at once serialize and gzip the canvas a few times,
  // not 2000 times.
  private serializedCache: SerializedCanvas | undefined;

  constructor(readonly size: CanvasSize) {
    this.pixels = new Int32Array(size.width * size.height).fill(UNPAINTED);
  }

  // A canvas saved earlier (MP-166): its pixels as pixelBytes() gave them and its last event.
  // The caller checks that the bytes belong to this size and the event to the log.
  static fromSaved(size: CanvasSize, bytes: Uint8Array, checkpoint: Checkpoint): CanvasStore {
    const canvas = new CanvasStore(size);
    if (bytes.byteLength !== canvas.pixels.byteLength) {
      throw new RangeError(
        `Saved canvas has ${bytes.byteLength} bytes, ${size.width}x${size.height} needs ${canvas.pixels.byteLength}`
      );
    }
    // Byte by byte, so the saved bytes need not be aligned to 4
    new Uint8Array(canvas.pixels.buffer).set(bytes);
    canvas.last = { ...checkpoint };
    return canvas;
  }

  apply({ eventId, pos, colorId, timestamp }: CanvasEvent) {
    // A position past the last cell (e.g. left over from a larger canvas) is not drawn,
    // but it is still in the log, so the checkpoint moves past it
    if (pos < this.pixels.length) this.pixels[pos] = colorId;
    this.last = { eventId, timestamp };
    this.serializedCache = undefined;
  }

  // The last applied event, what the live stream has to continue from
  get checkpoint(): Checkpoint {
    return this.last;
  }

  // The color ids as bytes, 4 per cell in the byte order of the machine (little-endian on
  // every platform the server runs on), for saving the canvas (MP-166). A view, not a copy:
  // it changes with the next apply, so it is written away before anything else runs.
  pixelBytes(): Uint8Array {
    return new Uint8Array(this.pixels.buffer, this.pixels.byteOffset, this.pixels.byteLength);
  }

  // The whole canvas with the checkpoint of its last event. Everything here is synchronous,
  // so no event can come between the copy of the pixels and the checkpoint.
  snapshot(): CanvasState {
    return { pixels: Array.from(this.pixels), ...this.last };
  }

  // The snapshot as GET /api/canvas sends it, serialized once per change. It is built from
  // snapshot(), so its bytes and its checkpoint come from the same moment, and any apply()
  // drops it: it is never older than its eventId says.
  serialized(): SerializedCanvas {
    this.serializedCache ??= serializeCanvas(this.snapshot());
    return this.serializedCache;
  }
}
