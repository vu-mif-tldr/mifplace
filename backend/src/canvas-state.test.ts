import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
import { describe, it, vi } from 'vitest';
import { CanvasStore, UNPAINTED } from './canvas-state.js';

const size = { width: 4, height: 3 };
const _ = UNPAINTED;

describe('CanvasStore', () => {
  it('starts all unpainted with a 0/0 checkpoint', () => {
    assert.deepEqual(new CanvasStore(size).snapshot(), {
      pixels: Array(12).fill(UNPAINTED),
      eventId: 0,
      timestamp: 0,
    });
  });

  it('keeps the last color of every cell, index = pos, and the last event as checkpoint', () => {
    const canvas = new CanvasStore(size);
    canvas.apply({ eventId: 1, pos: 5, colorId: 7, timestamp: 1000 });
    canvas.apply({ eventId: 2, pos: 11, colorId: 4, timestamp: 2000 });
    canvas.apply({ eventId: 3, pos: 5, colorId: 2, timestamp: 3000 });

    assert.deepEqual(canvas.snapshot(), {
      // prettier-ignore
      pixels: [
        _, _, _, _,
        _, 2, _, _,
        _, _, _, 4,
      ],
      eventId: 3,
      timestamp: 3000,
    });
  });

  it('skips a cell outside the canvas, but moves the checkpoint past it', () => {
    const canvas = new CanvasStore(size);
    canvas.apply({ eventId: 1, pos: 0, colorId: 7, timestamp: 1000 });
    // Outside a 4 x 3 canvas, e.g. left over from a larger one
    canvas.apply({ eventId: 2, pos: 12, colorId: 7, timestamp: 2000 });

    const snapshot = canvas.snapshot();
    assert.equal(snapshot.pixels.length, 12);
    assert.equal(snapshot.pixels[0], 7);
    assert.deepEqual([snapshot.eventId, snapshot.timestamp], [2, 2000]);
  });

  it('gives a copy, so a sent snapshot does not change with later events', () => {
    const canvas = new CanvasStore(size);
    const before = canvas.snapshot();

    canvas.apply({ eventId: 1, pos: 6, colorId: 6, timestamp: 5000 });
    assert.equal(before.pixels[6], UNPAINTED);
  });
});

describe('CanvasStore.serialized', () => {
  it('is the snapshot as JSON and gzipped, with its checkpoint', () => {
    const canvas = new CanvasStore(size);
    canvas.apply({ eventId: 4, pos: 1, colorId: 3, timestamp: 4000 });

    const serialized = canvas.serialized();
    assert.equal(serialized.eventId, 4);
    assert.deepEqual(JSON.parse(serialized.json.toString()), canvas.snapshot());
    assert.deepEqual(gunzipSync(serialized.gzip), serialized.json);
  });

  it('serializes once for any number of requests without a change between them', () => {
    const canvas = new CanvasStore(size);
    canvas.apply({ eventId: 1, pos: 0, colorId: 1, timestamp: 1000 });
    const stringify = vi.spyOn(JSON, 'stringify');
    try {
      const first = canvas.serialized();
      for (let i = 0; i < 5; i++) assert.equal(canvas.serialized(), first);
      assert.equal(stringify.mock.calls.length, 1);
    } finally {
      stringify.mockRestore();
    }
  });

  it('is built again after every change, so it is never older than its eventId', () => {
    const canvas = new CanvasStore(size);
    const empty = canvas.serialized();
    assert.equal(empty.eventId, 0);

    canvas.apply({ eventId: 1, pos: 2, colorId: 9, timestamp: 1000 });
    const painted = canvas.serialized();
    assert.notEqual(painted, empty);
    assert.equal(painted.eventId, 1);
    assert.equal(JSON.parse(painted.json.toString()).pixels[2], 9);

    // A cell outside the canvas changes no pixel, but moves the checkpoint past its event
    canvas.apply({ eventId: 2, pos: 99, colorId: 9, timestamp: 2000 });
    assert.equal(canvas.serialized().eventId, 2);
  });
});

describe('CanvasStore saved (MP-166)', () => {
  it('comes back from its pixel bytes with the same pixels and checkpoint', () => {
    const canvas = new CanvasStore(size);
    canvas.apply({ eventId: 1, pos: 5, colorId: 7, timestamp: 1000 });
    canvas.apply({ eventId: 2, pos: 11, colorId: 4, timestamp: 2000 });
    const bytes = new Uint8Array(canvas.pixelBytes());

    const restored = CanvasStore.fromSaved(size, bytes, canvas.checkpoint);
    assert.deepEqual(restored.snapshot(), canvas.snapshot());
    assert.deepEqual(restored.size, size);
  });

  it('reads bytes that do not start at a multiple of 4', () => {
    const canvas = new CanvasStore(size);
    canvas.apply({ eventId: 1, pos: 0, colorId: 3, timestamp: 1000 });
    const padded = new Uint8Array(1 + 48);
    padded.set(canvas.pixelBytes(), 1);

    const restored = CanvasStore.fromSaved(size, padded.subarray(1), canvas.checkpoint);
    assert.deepEqual(restored.snapshot(), canvas.snapshot());
  });

  it('pixelBytes is a view: 4 bytes per cell, following later applies', () => {
    const canvas = new CanvasStore(size);
    const bytes = canvas.pixelBytes();
    assert.equal(bytes.byteLength, 48);
    canvas.apply({ eventId: 1, pos: 2, colorId: 9, timestamp: 1000 });
    assert.equal(new DataView(bytes.buffer, bytes.byteOffset).getInt32(2 * 4, true), 9);
  });

  it('refuses bytes of another size', () => {
    assert.throws(
      () => CanvasStore.fromSaved(size, new Uint8Array(44), { eventId: 1, timestamp: 1 }),
      /44 bytes, 4x3 needs 48/
    );
  });
});
