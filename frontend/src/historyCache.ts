import type { Checkpoint, HistoryLog, LogColumns } from './timelapse';

// A copy of the history log in the browser (IndexedDB), kept between visits: the History mode
// (MP-49) then reads from GET /api/history only the events since the copy, not the whole log
// again after every reload. It is only a cache. Whatever fails (no IndexedDB, a private window,
// a full disk, the browser clearing the site's data) leaves the mode reading the log from the
// server, as without it.
//
// The copy cannot silently differ from the server's log. The log only grows (ADR-0001), and a
// restored backup cuts it and issues the ids again (ADR-0003). The server checks the checkpoint
// of the copy (the id and the time of its last event) and answers 409 when the log does not have
// it; then loadHistory resets the log, and the next save replaces the whole copy.
//
// The copy is kept in chunks of CHUNK_EVENTS events plus a meta entry with the length and the
// checkpoint. A full chunk never changes, so a save writes only the last chunk, the new ones and
// the meta, in one transaction. Two tabs may both write; each writes a beginning of the same
// log, and if they ever mixed two logs the checkpoint check above would throw the copy away.

export const CHUNK_EVENTS = 50_000;
// The shape of the entries; another one is not read
const FORMAT = 1;

type Meta = { format: number; length: number; checkpoint: Checkpoint; lastEventId: number };

// Where the copy lives: a few keyed values, written together
export interface CacheStore {
  get(key: string): Promise<unknown>;
  // Puts all the entries in one transaction; with clear, everything else goes first
  write(entries: [string, unknown][], clear: boolean): Promise<void>;
}

// What the store asks of navigator.storage
export type Persistence = Pick<StorageManager, 'persisted' | 'persist'>;

// Asks the browser to keep the site's data when the disk runs short, unless it does already.
// Without it the data is "best-effort", and the browser may clear it, all of it at once. Chrome
// and Safari decide by themselves; Firefox asks the user, so this is called only once there is a
// copy: after the user opened the History mode. A no is fine: the copy is only a cache.
async function persist(storage: Persistence) {
  try {
    if (!(await storage.persisted())) await storage.persist();
  } catch (error) {
    console.warn('Could not ask to keep the history cache', error);
  }
}

// The store in IndexedDB, or null where the browser has none. With storage (navigator.storage),
// the first write also asks the browser to keep the data.
export function indexedDbStore(
  factory: IDBFactory | undefined,
  { storage, name = 'mifplace-history' }: { storage?: Persistence; name?: string } = {}
): CacheStore | null {
  if (!factory) return null;
  const STORE = 'log';
  let opened: Promise<IDBDatabase> | null = null;
  let asked = false;
  const open = () =>
    (opened ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = factory.open(name, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      request.onsuccess = () => {
        const db = request.result;
        // A newer page wants another version: let it have the database
        db.onversionchange = () => {
          db.close();
          opened = null;
        };
        resolve(db);
      };
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error('The history cache is open in an older tab'));
    }).catch((error: unknown) => {
      // Try again next time
      opened = null;
      throw error;
    }));

  return {
    async get(key) {
      const db = await open();
      return new Promise((resolve, reject) => {
        const request = db.transaction(STORE).objectStore(STORE).get(key);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    },
    async write(entries, clear) {
      const db = await open();
      await new Promise<void>((resolve, reject) => {
        const transaction = db.transaction(STORE, 'readwrite');
        const store = transaction.objectStore(STORE);
        if (clear) store.clear();
        for (const [key, value] of entries) store.put(value, key);
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error ?? new Error('Aborted'));
      });
      if (storage && !asked) {
        asked = true;
        void persist(storage);
      }
    },
  };
}

const chunkKey = (index: number) => `chunk:${index}`;

function isMeta(value: unknown): value is Meta {
  const meta = value as Meta | undefined;
  return (
    meta?.format === FORMAT &&
    Number.isInteger(meta.length) &&
    meta.length >= 0 &&
    Number.isInteger(meta.checkpoint?.eventId) &&
    Number.isFinite(meta.checkpoint?.timestamp) &&
    Number.isInteger(meta.lastEventId)
  );
}

function isChunk(value: unknown, length: number): value is LogColumns {
  const chunk = value as LogColumns | undefined;
  return (
    chunk?.positions instanceof Int32Array &&
    chunk.colorIds instanceof Int32Array &&
    chunk.times instanceof Float64Array &&
    chunk.positions.length === length &&
    chunk.colorIds.length === length &&
    chunk.times.length === length
  );
}

export class HistoryCache {
  // What the copy holds of the log: its length, and the log's generation it was made from
  // (-1: unknown, the next save replaces the whole copy). A failed write leaves both as they
  // were: the transaction is undone as a whole, so the copy still holds what it held, and the
  // next save writes the same tail again, not the whole copy.
  private saved = 0;
  private generation = -1;
  // One read or write at a time, in the order asked
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly store: CacheStore | null,
    private readonly chunkEvents = CHUNK_EVENTS
  ) {}

  private enqueue<T>(work: () => Promise<T>): Promise<T> {
    const next = this.queue.then(work);
    this.queue = next.catch(() => undefined);
    return next;
  }

  // Fills an empty log from the copy. false when there is no whole copy to read (none yet, an
  // older format, a chunk missing) or reading failed; the log is then left empty.
  restore(log: HistoryLog): Promise<boolean> {
    return this.enqueue(async () => {
      if (!this.store || log.length > 0) return false;
      try {
        const meta = await this.store.get('meta');
        if (!isMeta(meta)) return false;
        const chunks: LogColumns[] = [];
        for (let index = 0; index * this.chunkEvents < meta.length; index++) {
          const length = Math.min(this.chunkEvents, meta.length - index * this.chunkEvents);
          const chunk = await this.store.get(chunkKey(index));
          if (!isChunk(chunk, length)) return false;
          chunks.push(chunk);
        }
        log.restore(chunks, meta.checkpoint, meta.lastEventId);
        this.saved = log.length;
        this.generation = log.generation;
        return true;
      } catch (error) {
        console.warn('Could not read the history cache', error);
        return false;
      }
    });
  }

  // Brings the copy up to the log: the chunks from the last one saved, and the meta. After a
  // reset of the log, the whole copy again. Never throws: a failed write only costs the next
  // visit a longer read.
  save(log: HistoryLog): Promise<void> {
    return this.enqueue(async () => {
      if (!this.store) return;
      const rewrite = log.generation !== this.generation;
      if (!rewrite && log.length === this.saved) return;
      // Taken now: the log may grow while the transaction runs
      const length = log.length;
      const generation = log.generation;
      const entries: [string, unknown][] = [];
      const first = rewrite ? 0 : Math.floor(this.saved / this.chunkEvents);
      for (let index = first; index * this.chunkEvents < length; index++) {
        const start = index * this.chunkEvents;
        entries.push([
          chunkKey(index),
          log.slice(start, Math.min(start + this.chunkEvents, length)),
        ]);
      }
      const meta: Meta = {
        format: FORMAT,
        length,
        checkpoint: { ...log.checkpoint },
        lastEventId: log.lastEventId,
      };
      entries.push(['meta', meta]);
      try {
        await this.store.write(entries, rewrite);
        this.saved = length;
        this.generation = generation;
      } catch (error) {
        console.warn('Could not save the history cache', error);
      }
    });
  }
}
