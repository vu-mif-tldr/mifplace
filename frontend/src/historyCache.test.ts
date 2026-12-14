import { describe, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import type { HistoryPage } from '@mifplace/shared';
import { HistoryCache, indexedDbStore, type CacheStore } from './historyCache';
import { HistoryLog, Replay } from './timelapse';

const T0 = Date.UTC(2026, 11, 1, 10, 0, 0);

// A log of `count` events a second apart, read as one page; cell i % 16, color i % 7
function page(after: { eventId: number; timestamp: number }, count: number): HistoryPage {
  const ids = Array.from({ length: count }, (_, i) => after.eventId + i);
  return {
    positions: ids.map((id) => id % 16),
    colorIds: ids.map((id) => id % 7),
    timeDeltas: ids.map((id) => (id === 0 ? T0 : 1000)),
    eventId: after.eventId + count,
    timestamp: after.eventId + count === 0 ? 0 : T0 + (after.eventId + count - 1) * 1000,
    lastEventId: after.eventId + count,
  };
}

function grow(log: HistoryLog, count: number) {
  log.append(page(log.checkpoint, count));
  return log;
}

// A store in memory that records the writes, and can be made to fail
function memoryStore() {
  const entries = new Map<string, unknown>();
  const writes: { keys: string[]; clear: boolean }[] = [];
  const store = {
    entries,
    writes,
    failing: false,
    async get(key: string) {
      if (store.failing) throw new Error('get failed');
      return entries.get(key);
    },
    async write(added: [string, unknown][], clear: boolean) {
      if (store.failing) throw new Error('write failed');
      if (clear) entries.clear();
      for (const [key, value] of added) entries.set(key, value);
      writes.push({ keys: added.map(([key]) => key), clear });
    },
  } satisfies CacheStore & Record<string, unknown>;
  return store;
}

const columns = (log: HistoryLog) => ({
  positions: [...log.positions.subarray(0, log.length)],
  colorIds: [...log.colorIds.subarray(0, log.length)],
  times: [...log.times.subarray(0, log.length)],
  checkpoint: log.checkpoint,
  lastEventId: log.lastEventId,
});

describe('HistoryCache', () => {
  it('keeps the log for the next visit, which reads it back as it was', async () => {
    const store = memoryStore();
    const log = grow(new HistoryLog(), 25);
    await new HistoryCache(store, 10).save(log);

    // A reload: a new page with an empty log
    const next = new HistoryLog();
    expect(await new HistoryCache(store, 10).restore(next)).toBe(true);
    expect(columns(next)).toEqual(columns(log));
    const [a, b] = [new Replay(log, 16), new Replay(next, 16)];
    a.moveTo(25);
    b.moveTo(25);
    expect(b.pixels).toEqual(a.pixels);
  });

  it('writes only the last chunk, the new ones and the meta, in one go', async () => {
    const store = memoryStore();
    const cache = new HistoryCache(store, 10);
    const log = grow(new HistoryLog(), 25);
    await cache.save(log);
    expect(store.writes[store.writes.length - 1]).toEqual({
      keys: ['chunk:0', 'chunk:1', 'chunk:2', 'meta'],
      clear: true,
    });

    grow(log, 12);
    await cache.save(log);
    // Chunk 2 had 5 events and is full now; chunk 3 has the other 7
    expect(store.writes[store.writes.length - 1]).toEqual({
      keys: ['chunk:2', 'chunk:3', 'meta'],
      clear: false,
    });

    // Nothing new: nothing written
    await cache.save(log);
    expect(store.writes).toHaveLength(2);

    const next = new HistoryLog();
    await new HistoryCache(store, 10).restore(next);
    expect(columns(next)).toEqual(columns(log));
  });

  it('goes on from a copy it restored without writing it again', async () => {
    const store = memoryStore();
    await new HistoryCache(store, 10).save(grow(new HistoryLog(), 20));
    const cache = new HistoryCache(store, 10);
    const log = new HistoryLog();
    await cache.restore(log);
    grow(log, 3);
    await cache.save(log);
    expect(store.writes[store.writes.length - 1]).toEqual({
      keys: ['chunk:2', 'meta'],
      clear: false,
    });
  });

  it('replaces the whole copy once the log was read again from the start', async () => {
    const store = memoryStore();
    const cache = new HistoryCache(store, 10);
    const log = grow(new HistoryLog(), 25);
    await cache.save(log);

    // The server had another log (409): loadHistory resets the log and reads it again
    log.reset();
    grow(log, 4);
    await cache.save(log);
    expect(store.writes[store.writes.length - 1]).toEqual({
      keys: ['chunk:0', 'meta'],
      clear: true,
    });
    expect([...store.entries.keys()].sort()).toEqual(['chunk:0', 'meta']);
  });

  it('reads nothing into the log unless the whole copy is there', async () => {
    const store = memoryStore();
    await new HistoryCache(store, 10).save(grow(new HistoryLog(), 25));

    const missing = memoryStore();
    for (const [key, value] of store.entries)
      if (key !== 'chunk:1') missing.entries.set(key, value);
    const short = memoryStore();
    for (const [key, value] of store.entries) short.entries.set(key, value);
    short.entries.set('chunk:2', grow(new HistoryLog(), 3).slice(0, 3));
    const older = memoryStore();
    for (const [key, value] of store.entries) older.entries.set(key, value);
    older.entries.set('meta', { ...(store.entries.get('meta') as object), format: 0 });

    for (const broken of [memoryStore(), missing, short, older]) {
      const log = new HistoryLog();
      expect(await new HistoryCache(broken, 10).restore(log)).toBe(false);
      expect(log.length).toBe(0);
    }
  });

  it('does not fill a log that has events already', async () => {
    const store = memoryStore();
    await new HistoryCache(store, 10).save(grow(new HistoryLog(), 25));
    const log = grow(new HistoryLog(), 2);
    expect(await new HistoryCache(store, 10).restore(log)).toBe(false);
    expect(log.length).toBe(2);
  });

  it('works without a store, and a failing one costs only the copy', async () => {
    const none = new HistoryCache(null);
    const log = grow(new HistoryLog(), 5);
    expect(await none.restore(new HistoryLog())).toBe(false);
    await expect(none.save(log)).resolves.toBeUndefined();

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const store = memoryStore();
    const cache = new HistoryCache(store, 10);
    store.failing = true;
    await expect(cache.save(log)).resolves.toBeUndefined();
    expect(await cache.restore(new HistoryLog())).toBe(false);

    // Working again: the next save writes the whole copy, as its state is unknown
    store.failing = false;
    await cache.save(grow(log, 1));
    expect(store.writes[store.writes.length - 1]).toEqual({
      keys: ['chunk:0', 'meta'],
      clear: true,
    });
    expect(warn).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });

  it('after a failed save writes the same tail again, not the whole copy', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const store = memoryStore();
    const cache = new HistoryCache(store, 10);
    const log = grow(new HistoryLog(), 25);
    await cache.save(log);

    store.failing = true;
    await cache.save(grow(log, 10));
    store.failing = false;
    await cache.save(grow(log, 1));
    expect(store.writes[store.writes.length - 1]).toEqual({
      keys: ['chunk:2', 'chunk:3', 'meta'],
      clear: false,
    });
    const next = new HistoryLog();
    expect(await new HistoryCache(store, 10).restore(next)).toBe(true);
    expect(columns(next)).toEqual(columns(log));
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it('saves a snapshot of the log as it was when asked, in the order asked', async () => {
    const store = memoryStore();
    const cache = new HistoryCache(store, 10);
    const log = grow(new HistoryLog(), 5);
    const first = cache.save(log);
    const second = cache.save(grow(log, 10));
    await Promise.all([first, second]);
    const next = new HistoryLog();
    await new HistoryCache(store, 10).restore(next);
    expect(columns(next)).toEqual(columns(log));
  });
});

describe('indexedDbStore', () => {
  it('is null where the browser has no IndexedDB', () => {
    expect(indexedDbStore(undefined)).toBeNull();
  });

  it('keeps the copy in IndexedDB across pages', async () => {
    const factory = new IDBFactory();
    const log = grow(new HistoryLog(), 120);
    await new HistoryCache(indexedDbStore(factory), 50).save(log);
    grow(log, 7);
    await new HistoryCache(indexedDbStore(factory), 50).save(log);

    // Another page of the same browser
    const next = new HistoryLog();
    expect(await new HistoryCache(indexedDbStore(factory), 50).restore(next)).toBe(true);
    expect(columns(next)).toEqual(columns(log));
  });

  it('clears what was there when asked to', async () => {
    const store = indexedDbStore(new IDBFactory())!;
    await store.write(
      [
        ['a', 1],
        ['b', 2],
      ],
      false
    );
    await store.write([['c', 3]], true);
    expect(await store.get('a')).toBeUndefined();
    expect(await store.get('c')).toBe(3);
  });

  // navigator.storage, answering persisted() with `persisted`
  function storage(persisted: boolean) {
    return { persisted: vi.fn(async () => persisted), persist: vi.fn(async () => true) };
  }

  it('asks the browser to keep the data once there is a copy, and only once', async () => {
    const asked = storage(false);
    const store = indexedDbStore(new IDBFactory(), { storage: asked })!;
    await store.get('meta');
    expect(asked.persisted).not.toHaveBeenCalled();

    await store.write([['a', 1]], false);
    await store.write([['b', 2]], false);
    await vi.waitFor(() => expect(asked.persist).toHaveBeenCalledTimes(1));
    expect(asked.persisted).toHaveBeenCalledTimes(1);

    const kept = storage(true);
    await indexedDbStore(new IDBFactory(), { storage: kept })!.write([['a', 1]], false);
    await vi.waitFor(() => expect(kept.persisted).toHaveBeenCalledTimes(1));
    expect(kept.persist).not.toHaveBeenCalled();
  });

  it('writes the copy also when the browser will not say about keeping it', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const failing = {
      persisted: vi.fn(async () => {
        throw new Error('no');
      }),
      persist: vi.fn(async () => true),
    };
    const store = indexedDbStore(new IDBFactory(), { storage: failing })!;
    await store.write([['a', 1]], false);
    expect(await store.get('a')).toBe(1);
    await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(1));
    expect(failing.persist).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});
