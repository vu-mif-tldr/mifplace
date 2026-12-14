import type { HistoryRow } from '@mifplace/db';
import type { HistoryPage } from '@mifplace/shared';
import type { Checkpoint } from './live/protocol.js';

// The history of the canvas for its replay in the browser (GET /api/history, MP-111, FR-20):
// the event log page by page, from a checkpoint, as columns (HistoryPageSchema). The page reads
// it once per visit to the History mode and plays it back itself; the server only reads the log.

// Events in one page. A page of 50 000 is about 0.6 MB of JSON, 0.2 MB as Caddy sends it
// compressed, and takes about 6 ms to read and encode (measured on a log of a million events,
// docs/api.md); a million events, about 40 hours of a busy canvas, are 20 requests.
export const DEFAULT_HISTORY_PAGE_EVENTS = 50_000;

// What the history needs from the database (MifDb implements it)
export interface HistoryStore {
  getHistoryPage(afterId: number, limit: number): HistoryRow[];
  getEventTimestamp(id: number): number | undefined;
  getLastEventId(): number;
}

export type HistoryAnswer =
  // json: the HistoryPage, encoded. full: the page holds as many events as a page may, so the
  // log goes on after it and these events will not change: the browser may keep the answer.
  | { kind: 'page'; json: string; full: boolean }
  // The log has no event with the checkpoint's id and time: a backup was restored and ids were
  // issued again (ADR-0003), so the pages read so far may not be this log. Start again at 0.
  | { kind: 'changed' };

// One page of at most `limit` events after the checkpoint. { eventId: 0, timestamp: 0 } is the
// start of the log. The store is read synchronously and the server is the only writer of the
// log (ADR-0005), so the page and lastEventId are read at the same point of it.
export function readHistoryPage(
  store: HistoryStore,
  after: Checkpoint,
  limit: number = DEFAULT_HISTORY_PAGE_EVENTS
): HistoryAnswer {
  if (!inLog(store, after)) return { kind: 'changed' };

  const rows = store.getHistoryPage(after.eventId, limit);
  const positions = new Array<number>(rows.length);
  const colorIds = new Array<number>(rows.length);
  const timeDeltas = new Array<number>(rows.length);
  let previous = after.timestamp;
  rows.forEach((row, i) => {
    positions[i] = row.position;
    colorIds[i] = row.color_id;
    timeDeltas[i] = row.timestamp - previous;
    previous = row.timestamp;
  });

  const last = rows[rows.length - 1] as HistoryRow | undefined;
  const page: HistoryPage = {
    positions,
    colorIds,
    timeDeltas,
    eventId: last ? last.id : after.eventId,
    timestamp: last ? last.timestamp : after.timestamp,
    lastEventId: store.getLastEventId(),
  };
  return { kind: 'page', json: JSON.stringify(page), full: rows.length === limit };
}

// Whether the checkpoint is a point of this log: the start, or an event with that id and time
function inLog(store: HistoryStore, { eventId, timestamp }: Checkpoint): boolean {
  if (eventId === 0) return timestamp === 0;
  return store.getEventTimestamp(eventId) === timestamp;
}
