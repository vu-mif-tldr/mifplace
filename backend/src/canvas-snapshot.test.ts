import assert from 'node:assert/strict';
import { afterEach, describe, it, vi } from 'vitest';
import type { CanvasSnapshotRow } from '@mifplace/db';
import { CanvasStore } from './canvas-state.js';
import {
  CanvasSaver,
  DEFAULT_CANVAS_SNAPSHOT_EVENTS,
  DEFAULT_CANVAS_SNAPSHOT_SECONDS,
  canvasSnapshotOptionsFromEnv,
  type CanvasSnapshotOptions,
  type SavedCanvas,
} from './canvas-snapshot.js';

const size = { width: 4, height: 3 };

describe('canvasSnapshotOptionsFromEnv', () => {
  it('defaults to every 10000 events or every 5 minutes', () => {
    assert.equal(DEFAULT_CANVAS_SNAPSHOT_EVENTS, 10_000);
    assert.equal(DEFAULT_CANVAS_SNAPSHOT_SECONDS, 300);
    assert.deepEqual(canvasSnapshotOptionsFromEnv({}), { everyEvents: 10_000, everyMs: 300_000 });
    assert.deepEqual(
      canvasSnapshotOptionsFromEnv({ CANVAS_SNAPSHOT_EVENTS: '', CANVAS_SNAPSHOT_SECONDS: '' }),
      { everyEvents: 10_000, everyMs: 300_000 }
    );
  });

  it('reads both, 0 turns one off', () => {
    assert.deepEqual(
      canvasSnapshotOptionsFromEnv({ CANVAS_SNAPSHOT_EVENTS: '500', CANVAS_SNAPSHOT_SECONDS: '0' }),
      { everyEvents: 500, everyMs: 0 }
    );
    assert.deepEqual(
      canvasSnapshotOptionsFromEnv({ CANVAS_SNAPSHOT_EVENTS: '0', CANVAS_SNAPSHOT_SECONDS: '60' }),
      { everyEvents: 0, everyMs: 60_000 }
    );
  });

  it('stops the start on anything that is not a whole number, or more than a day', () => {
    for (const value of ['-1', '1.5', '1e3', ' 10', 'often']) {
      assert.throws(
        () => canvasSnapshotOptionsFromEnv({ CANVAS_SNAPSHOT_EVENTS: value }),
        /Invalid CANVAS_SNAPSHOT_EVENTS/
      );
      assert.throws(
        () => canvasSnapshotOptionsFromEnv({ CANVAS_SNAPSHOT_SECONDS: value }),
        /Invalid CANVAS_SNAPSHOT_SECONDS/
      );
    }
    assert.throws(
      () => canvasSnapshotOptionsFromEnv({ CANVAS_SNAPSHOT_SECONDS: '86401' }),
      /Invalid CANVAS_SNAPSHOT_SECONDS: 86401/
    );
    assert.deepEqual(
      canvasSnapshotOptionsFromEnv({ CANVAS_SNAPSHOT_SECONDS: '86400' }).everyMs,
      86_400_000
    );
  });
});

describe('CanvasSaver', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  function setup(
    options: CanvasSnapshotOptions,
    saved: SavedCanvas = { eventId: 0, timestamp: 0 }
  ) {
    const rows: CanvasSnapshotRow[] = [];
    // Copies the pixels, as the database does: the canvas hands out a view
    const store = {
      saveCanvasSnapshot: (row: CanvasSnapshotRow) =>
        rows.push({ ...row, pixels: new Uint8Array(row.pixels) }),
    };
    const canvas = new CanvasStore(size);
    const saver = new CanvasSaver(store, canvas, options, saved, () => 42);
    let id = 0;
    // An event applied and noted, as boot.ts does for every pixel
    const place = (pos = 1, colorId = 3) => {
      id += 1;
      canvas.apply({ eventId: id, pos, colorId, timestamp: id * 1000 });
      saver.noteEvent();
    };
    return { rows, store, canvas, saver, place };
  }

  it('saves the pixels, the size and the last event', () => {
    const { rows, canvas, saver, place } = setup({ everyEvents: 0, everyMs: 0 });
    place(5, 7);

    assert.equal(saver.save(), true);
    assert.equal(rows.length, 1);
    assert.deepEqual(
      { ...rows[0], pixels: undefined },
      {
        last_event_id: 1,
        last_event_at: 1000,
        width: 4,
        height: 3,
        pixels: undefined,
        saved_at: 42,
      }
    );
    assert.deepEqual(
      CanvasStore.fromSaved(size, rows[0].pixels, canvas.checkpoint).snapshot(),
      canvas.snapshot()
    );
    assert.deepEqual(saver.savedCheckpoint, { eventId: 1, timestamp: 1000 });
  });

  it('writes nothing for an empty canvas or one that did not change', () => {
    const { rows, saver, place } = setup({ everyEvents: 0, everyMs: 0 });
    assert.equal(saver.save(), false);
    place();
    assert.equal(saver.save(), true);
    assert.equal(saver.save(), false);
    assert.equal(rows.length, 1);
  });

  it('does not write again the canvas the start came from', () => {
    const { rows, canvas, saver, place } = setup(
      { everyEvents: 0, everyMs: 0 },
      { eventId: 1, timestamp: 1000 }
    );
    place();
    assert.deepEqual(canvas.checkpoint, { eventId: 1, timestamp: 1000 });
    assert.equal(saver.save(), false);
    place();
    assert.equal(saver.save(), true);
    assert.equal(rows.length, 1);
  });

  it('saves after every n events', () => {
    const { rows, place } = setup({ everyEvents: 3, everyMs: 0 });
    for (let i = 0; i < 7; i += 1) place();
    assert.deepEqual(
      rows.map((r) => r.last_event_id),
      [3, 6]
    );
  });

  it('counts from the last save, whatever triggered it', () => {
    const { rows, saver, place } = setup({ everyEvents: 3, everyMs: 0 });
    place();
    place();
    saver.save();
    place();
    place();
    assert.deepEqual(
      rows.map((r) => r.last_event_id),
      [2]
    );
    place();
    assert.deepEqual(
      rows.map((r) => r.last_event_id),
      [2, 5]
    );
  });

  it('never saves by count with everyEvents 0', () => {
    const { rows, place } = setup({ everyEvents: 0, everyMs: 0 });
    for (let i = 0; i < 100; i += 1) place();
    assert.equal(rows.length, 0);
  });

  it('saves on the timer only when something changed, until stopped', () => {
    vi.useFakeTimers();
    const { rows, saver, place } = setup({ everyEvents: 0, everyMs: 60_000 });
    saver.start();
    vi.advanceTimersByTime(60_000);
    assert.equal(rows.length, 0);

    place();
    vi.advanceTimersByTime(60_000);
    vi.advanceTimersByTime(60_000);
    assert.equal(rows.length, 1);

    place();
    saver.stop();
    vi.advanceTimersByTime(120_000);
    assert.equal(rows.length, 1);
  });

  it('starts no timer with everyMs 0', () => {
    vi.useFakeTimers();
    const { saver } = setup({ everyEvents: 0, everyMs: 0 });
    saver.start();
    assert.equal(vi.getTimerCount(), 0);
  });

  it('logs a failed save and goes on, trying again later', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { store, saver, place } = setup({ everyEvents: 2, everyMs: 0 });
    const save = vi.spyOn(store, 'saveCanvasSnapshot').mockImplementationOnce(() => {
      throw new Error('disk I/O error');
    });

    place();
    assert.doesNotThrow(() => place());
    assert.equal(save.mock.calls.length, 1);
    assert.match(
      String(error.mock.calls[0]?.[0]),
      /Cannot save the canvas at event 2: disk I\/O error/
    );
    assert.deepEqual(saver.savedCheckpoint, { eventId: 0, timestamp: 0 });
    // GET /health sees it
    const failure = { at: 42, message: 'disk I/O error' };
    assert.deepEqual(saver.status(), { savedUpTo: 0, savedAt: null, lastError: failure });

    // Not on every event after the failure, but after the next n
    place();
    assert.equal(save.mock.calls.length, 1);
    place();
    assert.equal(save.mock.calls.length, 2);
    assert.deepEqual(saver.savedCheckpoint, { eventId: 4, timestamp: 4000 });
    // The failure stays for the administrators; a save after it says it is over
    assert.deepEqual(saver.status(), { savedUpTo: 4, savedAt: 42, lastError: failure });
  });

  it('reports when the canvas the start came from was saved', () => {
    const started = setup(
      { everyEvents: 0, everyMs: 0 },
      { eventId: 1, timestamp: 1000, savedAt: 7 }
    );
    assert.deepEqual(started.saver.status(), { savedUpTo: 1, savedAt: 7, lastError: null });
    assert.deepEqual(started.saver.savedCheckpoint, { eventId: 1, timestamp: 1000 });
    const empty = setup({ everyEvents: 0, everyMs: 0 });
    assert.deepEqual(empty.saver.status(), { savedUpTo: 0, savedAt: null, lastError: null });
  });
});
