import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import Database from 'better-sqlite3';
import { MIGRATIONS_DIR, MifDb, loadMigrations, migrate } from '@mifplace/db';
import { UNPAINTED } from './canvas-state.js';
import { loadCanvas, placePixel, restoreCanvas } from './canvas-log.js';
import { CanvasSaver } from './canvas-snapshot.js';

const size = { width: 4, height: 3 };

function openMifDb() {
  const db = new Database(':memory:');
  migrate(db, loadMigrations(MIGRATIONS_DIR));
  return new MifDb(db);
}

describe('loadCanvas', () => {
  it('is all unpainted with a 0/0 checkpoint for an empty log', () => {
    const mif = openMifDb();

    assert.deepEqual(loadCanvas(mif, size).snapshot(), {
      pixels: Array(12).fill(UNPAINTED),
      eventId: 0,
      timestamp: 0,
    });
    mif.close();
  });

  it('builds the canvas and the checkpoint from the log', () => {
    const mif = openMifDb();
    mif.appendEvent({ user_id: 0, color_id: 7, position: 5 }, 1000);
    mif.appendEvent({ user_id: 0, color_id: 2, position: 5 }, 2000);

    const snapshot = loadCanvas(mif, size).snapshot();
    assert.equal(snapshot.pixels[5], 2);
    assert.deepEqual([snapshot.eventId, snapshot.timestamp], [2, 2000]);
    mif.close();
  });
});

describe('placePixel', () => {
  it('saves the event to the log, then to memory, and returns it with its id', () => {
    const mif = openMifDb();
    const canvas = loadCanvas(mif, size);

    assert.deepEqual(placePixel(mif, canvas, { user_id: 0, color_id: 6, position: 6 }, 5000), {
      event: { eventId: 1, pos: 6, colorId: 6, timestamp: 5000 },
      repeated: false,
    });

    const snapshot = canvas.snapshot();
    assert.equal(snapshot.pixels[6], 6);
    assert.deepEqual([snapshot.eventId, snapshot.timestamp], [1, 5000]);
    assert.deepEqual(mif.getPixelHistory(6, 10), [
      { id: 1, user_id: 0, color_id: 6, position: 6, timestamp: 5000 },
    ]);
    mif.close();
  });

  it('returns the first event for a repeated request id and leaves memory alone', () => {
    const mif = openMifDb();
    const canvas = loadCanvas(mif, size);
    const pixel = { user_id: 0, color_id: 6, position: 6, request_id: 'retry-0123456789ab' };
    const first = placePixel(mif, canvas, pixel, 5000);
    placePixel(mif, canvas, { user_id: 0, color_id: 2, position: 6 }, 5500);
    const before = canvas.snapshot();

    assert.deepEqual(placePixel(mif, canvas, pixel, 6000, { cooldownMs: 60_000 }), {
      event: first.event,
      repeated: true,
    });
    // The later pixel stays on top: the repeat is not applied again
    assert.deepEqual(canvas.snapshot(), before);
    assert.equal(mif.getLastEventId(), 2);
    mif.close();
  });

  it('leaves memory as it was when the database rejects the event', () => {
    const mif = openMifDb();
    const canvas = loadCanvas(mif, size);
    placePixel(mif, canvas, { user_id: 0, color_id: 6, position: 6 }, 5000);
    const before = canvas.snapshot();

    // The events table has CHECK (position >= 0)
    assert.throws(() => placePixel(mif, canvas, { user_id: 0, color_id: 3, position: -1 }, 6000));
    assert.deepEqual(canvas.snapshot(), before);
    mif.close();
  });

  it('gives the same canvas after a restart: memory and the log agree', () => {
    const mif = openMifDb();
    const canvas = loadCanvas(mif, size);
    placePixel(mif, canvas, { user_id: 0, color_id: 6, position: 6 }, 5000);
    placePixel(mif, canvas, { user_id: 0, color_id: 1, position: 0 }, 6000);
    placePixel(mif, canvas, { user_id: 0, color_id: 3, position: 6 }, 7000);

    assert.deepEqual(loadCanvas(mif, size).snapshot(), canvas.snapshot());
    mif.close();
  });
});

describe('restoreCanvas (MP-166)', () => {
  // Saves whatever the canvas holds now, as the server does
  function save(mif: MifDb, canvas: ReturnType<typeof loadCanvas>) {
    const saver = new CanvasSaver(
      mif,
      canvas,
      { everyEvents: 0, everyMs: 0 },
      {
        eventId: 0,
        timestamp: 0,
      }
    );
    assert.equal(saver.save(), true);
  }

  // A small deterministic generator, so a failure can be repeated
  function random(seed: number) {
    let state = seed;
    return (n: number) => {
      state = (state * 1_103_515_245 + 12_345) % 2 ** 31;
      return state % n;
    };
  }

  it('replays the whole log when nothing was saved', () => {
    const mif = openMifDb();
    mif.appendEvent({ user_id: 0, color_id: 7, position: 5 }, 1000);
    mif.appendEvent({ user_id: 0, color_id: 2, position: 6 }, 2000);

    const restored = restoreCanvas(mif, size);
    assert.equal(restored.saved, null);
    assert.equal(restored.savedAt, null);
    assert.equal(restored.skipped, 'no saved canvas');
    assert.equal(restored.replayed, 2);
    assert.deepEqual(restored.canvas.snapshot(), loadCanvas(mif, size).snapshot());
    mif.close();
  });

  it('gives an empty canvas for an empty log', () => {
    const mif = openMifDb();
    const restored = restoreCanvas(mif, size);
    assert.equal(restored.replayed, 0);
    assert.deepEqual(restored.canvas.snapshot(), loadCanvas(mif, size).snapshot());
    mif.close();
  });

  it('equals the full replay: saved canvas plus the events after it', () => {
    const mif = openMifDb();
    const canvas = loadCanvas(mif, size);
    const next = random(166);
    let now = 1000;
    // Positions up to 14 of 12 cells: an event past the last cell moves the checkpoint only
    const place = () =>
      placePixel(mif, canvas, { user_id: 0, color_id: next(16), position: next(15) }, (now += 7));

    for (let i = 0; i < 500; i += 1) place();
    save(mif, canvas);
    for (let i = 0; i < 300; i += 1) place();

    const restored = restoreCanvas(mif, size);
    assert.deepEqual(restored.saved, { eventId: 500, timestamp: 1000 + 500 * 7 });
    // When it was saved, for GET /health (the saver here uses the clock)
    assert.equal(typeof restored.savedAt, 'number');
    assert.equal(restored.skipped, undefined);
    assert.equal(restored.replayed, 300);
    assert.deepEqual(restored.canvas.snapshot(), loadCanvas(mif, size).snapshot());
    assert.deepEqual(restored.canvas.snapshot(), canvas.snapshot());
    mif.close();
  });

  it('replays nothing when the canvas was saved at the last event', () => {
    const mif = openMifDb();
    const canvas = loadCanvas(mif, size);
    placePixel(mif, canvas, { user_id: 0, color_id: 6, position: 6 }, 5000);
    save(mif, canvas);

    const restored = restoreCanvas(mif, size);
    assert.equal(restored.replayed, 0);
    assert.deepEqual(restored.canvas.snapshot(), canvas.snapshot());
    mif.close();
  });

  it('starts from the saved pixels, not from the log', () => {
    const mif = openMifDb();
    const canvas = loadCanvas(mif, size);
    placePixel(mif, canvas, { user_id: 0, color_id: 6, position: 6 }, 5000);
    // A saved canvas that differs from the log in cell 0: only a start that reads it shows it
    const pixels = new Int32Array(12).fill(UNPAINTED);
    pixels[0] = 9;
    pixels[6] = 6;
    mif.saveCanvasSnapshot({
      last_event_id: 1,
      last_event_at: 5000,
      ...size,
      pixels: new Uint8Array(pixels.buffer),
      saved_at: 6000,
    });

    assert.equal(restoreCanvas(mif, size).canvas.snapshot().pixels[0], 9);
    mif.close();
  });

  describe('replays the whole log instead when the saved canvas', () => {
    function withSaved(change: (mif: MifDb) => void) {
      const mif = openMifDb();
      const canvas = loadCanvas(mif, size);
      placePixel(mif, canvas, { user_id: 0, color_id: 6, position: 6 }, 5000);
      placePixel(mif, canvas, { user_id: 0, color_id: 2, position: 1 }, 6000);
      save(mif, canvas);
      change(mif);
      const restored = restoreCanvas(mif, size);
      assert.equal(restored.saved, null);
      assert.equal(restored.replayed, mif.getLastEventId());
      assert.deepEqual(restored.canvas.snapshot(), loadCanvas(mif, size).snapshot());
      mif.close();
      return restored.skipped;
    }

    it('has another size', () => {
      const skipped = withSaved((mif) =>
        mif.saveCanvasSnapshot({
          last_event_id: 2,
          last_event_at: 6000,
          width: 2,
          height: 2,
          pixels: new Uint8Array(16),
          saved_at: 7000,
        })
      );
      assert.equal(skipped, 'the saved canvas is 2x2, the canvas 4x3');
    });

    it('ends with an event the log does not have', () => {
      const skipped = withSaved((mif) =>
        mif.saveCanvasSnapshot({
          last_event_id: 3,
          last_event_at: 7000,
          ...size,
          pixels: new Uint8Array(48),
          saved_at: 8000,
        })
      );
      assert.equal(skipped, 'its last event 3 is not in the log');
    });

    it('ends with an id that has another time in the log (a restored backup)', () => {
      const skipped = withSaved((mif) =>
        mif.saveCanvasSnapshot({
          last_event_id: 2,
          last_event_at: 6001,
          ...size,
          pixels: new Uint8Array(48),
          saved_at: 8000,
        })
      );
      assert.equal(skipped, 'its last event 2 has another time in the log');
    });
  });
});
