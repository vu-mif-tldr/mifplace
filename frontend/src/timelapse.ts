import type { HistoryPage } from '@mifplace/shared';
import { HistoryChangedError } from './api';

// The timelapse of the History mode (FR-20, MP-49): the event log, read page by page from
// GET /api/history, played back on the page. Everything here is plain data and arithmetic, so it
// is tested without a browser; HistoryDock.vue runs the clock and draws the frames.

// A cell nobody has painted yet, as in the snapshot of GET /api/canvas
export const UNPAINTED = -1;

// How much of the log one second of playback shows, from slow to fast. The page picks the
// slowest that plays the chosen period in about a minute; the user may pick another.
export const SPEEDS_MS: readonly number[] = [
  60_000, // a minute a second
  10 * 60_000,
  60 * 60_000, // an hour a second
  6 * 60 * 60_000,
  24 * 60 * 60_000, // a day a second
];
export const TARGET_PLAYBACK_S = 60;

// A pause in the log (a night, a quiet weekend) plays for at most this long: the timelapse shows
// the canvas changing, not the canvas waiting
export const MAX_PAUSE_PLAYED_S = 1;

export type Checkpoint = { eventId: number; timestamp: number };
export type LogColumns = { positions: Int32Array; colorIds: Int32Array; times: Float64Array };

// The history read so far, as columns that grow page by page. times are the times of the events
// in Unix ms, never going back: the log is in id order, and an event whose time is older than
// the one before it (a server clock that went back) is placed at the time of the one before, so
// the timeline can be searched by time.
export class HistoryLog {
  positions = new Int32Array(0);
  colorIds = new Int32Array(0);
  times = new Float64Array(0);
  length = 0;
  // The last event read: where the next page starts
  checkpoint: Checkpoint = { eventId: 0, timestamp: 0 };
  // The newest event of the log when the last page was read
  lastEventId = 0;
  // Counts the resets: a copy of the log (historyCache.ts) made before one is not a part of it
  generation = 0;

  append(page: HistoryPage): void {
    const added = page.positions.length;
    this.reserve(this.length + added);
    let time = this.checkpoint.timestamp;
    let ordered = this.length > 0 ? this.times[this.length - 1] : 0;
    for (let i = 0; i < added; i++) {
      time += page.timeDeltas[i];
      ordered = Math.max(ordered, time);
      this.positions[this.length + i] = page.positions[i];
      this.colorIds[this.length + i] = page.colorIds[i];
      this.times[this.length + i] = ordered;
    }
    this.length += added;
    this.checkpoint = { eventId: page.eventId, timestamp: page.timestamp };
    this.lastEventId = page.lastEventId;
  }

  // Forget everything: the log the pages came from is not the log of the server any more
  reset(): void {
    this.length = 0;
    this.checkpoint = { eventId: 0, timestamp: 0 };
    this.lastEventId = 0;
    this.generation++;
  }

  // Everything again from columns read before (historyCache.ts), in order; times as kept here
  restore(chunks: LogColumns[], checkpoint: Checkpoint, lastEventId: number): void {
    this.reset();
    this.reserve(chunks.reduce((sum, chunk) => sum + chunk.positions.length, 0));
    for (const { positions, colorIds, times } of chunks) {
      this.positions.set(positions, this.length);
      this.colorIds.set(colorIds, this.length);
      this.times.set(times, this.length);
      this.length += positions.length;
    }
    this.checkpoint = { ...checkpoint };
    this.lastEventId = lastEventId;
  }

  // A copy of the events from `start` to `end`, as columns
  slice(start: number, end: number): LogColumns {
    return {
      positions: this.positions.slice(start, end),
      colorIds: this.colorIds.slice(start, end),
      times: this.times.slice(start, end),
    };
  }

  // Room for `needed` events: the columns double, so a million events are copied about 20 times
  private reserve(needed: number): void {
    if (needed <= this.positions.length) return;
    const capacity = Math.max(needed, this.positions.length * 2, 1024);
    const grow = <T extends Int32Array | Float64Array>(old: T, fresh: T): T => {
      fresh.set(old.subarray(0, this.length));
      return fresh;
    };
    this.positions = grow(this.positions, new Int32Array(capacity));
    this.colorIds = grow(this.colorIds, new Int32Array(capacity));
    this.times = grow(this.times, new Float64Array(capacity));
  }
}

// Reads the history the log does not have yet, up to the newest event, page after page from its
// checkpoint: the first time the whole log, after that only what came since. progress(read, of)
// after every page, in event ids. A log the server no longer has (a restored backup, a 409) is
// read again from the start, once.
export async function loadHistory(
  log: HistoryLog,
  fetchPage: (after: { eventId: number; timestamp: number }) => Promise<HistoryPage>,
  progress?: (read: number, of: number) => void
): Promise<void> {
  let restarted = false;
  for (;;) {
    let page: HistoryPage;
    try {
      page = await fetchPage(log.checkpoint);
    } catch (error) {
      if (!(error instanceof HistoryChangedError) || restarted) throw error;
      restarted = true;
      log.reset();
      continue;
    }
    log.append(page);
    progress?.(page.eventId, page.lastEventId);
    if (page.positions.length === 0 || page.eventId >= page.lastEventId) return;
  }
}

// How many of the sorted times are at most t (with strict: below t)
export function countUpTo(times: ArrayLike<number>, length: number, t: number, strict = false) {
  let low = 0;
  let high = length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (strict ? times[middle] < t : times[middle] <= t) low = middle + 1;
    else high = middle;
  }
  return low;
}

// The playback of a period of the log at one speed. The canvas starts as it was at `from`
// (every event before it applied) and ends as it was at `to`. Playback time is log time with
// every pause cut to MAX_PAUSE_PLAYED_S of playback; at[i] is when the event start + i shows,
// in ms of that time from `from`, and the clock runs `speed` ms of it per second.
export class Timeline {
  // Events applied before the first frame, and after the last one
  readonly start: number;
  readonly end: number;
  readonly at: Float64Array;
  // ms of (cut) log time the period plays; the playback lasts duration / speed seconds
  readonly duration: number;

  constructor(
    readonly log: HistoryLog,
    readonly from: number,
    readonly to: number,
    readonly speed: number
  ) {
    this.start = countUpTo(log.times, log.length, from, true);
    this.end = countUpTo(log.times, log.length, to);
    const longest = speed * MAX_PAUSE_PLAYED_S;
    this.at = new Float64Array(Math.max(0, this.end - this.start));
    let previous = from;
    let played = 0;
    for (let i = 0; i < this.at.length; i++) {
      const time = log.times[this.start + i];
      played += Math.min(time - previous, longest);
      this.at[i] = played;
      previous = time;
    }
    this.duration = played;
  }

  // How many events of the log the canvas shows at playback time t (0 to duration)
  eventsAt(t: number): number {
    return this.start + countUpTo(this.at, this.at.length, t);
  }

  // Playback time of the frame that shows the first `events` events of the log
  timeOf(events: number): number {
    const i = Math.min(Math.max(events, this.start), this.end) - this.start;
    return i === 0 ? 0 : this.at[i - 1];
  }

  // The moment of the log a frame shows: the time of its last event, `from` before the first
  momentOf(events: number): number {
    return events > this.start ? this.log.times[events - 1] : this.from;
  }
}

// The slowest speed that plays the period in TARGET_PLAYBACK_S or less, the fastest if none does
export function defaultSpeed(log: HistoryLog, from: number, to: number): number {
  for (const speed of SPEEDS_MS) {
    if (new Timeline(log, from, to, speed).duration / speed <= TARGET_PLAYBACK_S) return speed;
  }
  return SPEEDS_MS[SPEEDS_MS.length - 1];
}

// The canvas after the first `count` events of the log: the color id of every cell, index =
// position. Going forward applies only the events in between; going back starts again from the
// empty canvas, which for a million events takes a few milliseconds.
export class Replay {
  readonly pixels: Int32Array;
  applied = 0;

  constructor(
    private readonly log: HistoryLog,
    cells: number
  ) {
    this.pixels = new Int32Array(cells).fill(UNPAINTED);
  }

  moveTo(count: number): void {
    const target = Math.min(Math.max(0, count), this.log.length);
    if (target < this.applied) {
      this.pixels.fill(UNPAINTED);
      this.applied = 0;
    }
    const { positions, colorIds } = this.log;
    const cells = this.pixels.length;
    for (let i = this.applied; i < target; i++) {
      // A position outside this canvas (it was larger once) is skipped
      if (positions[i] < cells) this.pixels[positions[i]] = colorIds[i];
    }
    this.applied = target;
  }
}

// The value of an <input type="datetime-local"> for a moment, in local time to the minute:
// "2026-12-14T16:05"
export function toDateTimeInput(ms: number): string {
  const date = new Date(ms);
  const two = (n: number) => String(n).padStart(2, '0');
  return (
    `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}` +
    `T${two(date.getHours())}:${two(date.getMinutes())}`
  );
}

// The moment of such a value (local time), NaN for anything else (an empty field)
export function fromDateTimeInput(value: string): number {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value)) return NaN;
  return new Date(value).getTime();
}

const MINUTE_MS = 60_000;

// The whole log as a period in whole minutes, as the fields show it: from the minute of the
// first event to the end of the minute of the last one
export function wholePeriod(log: HistoryLog): { from: number; to: number } {
  const first = log.times[0];
  const last = log.times[log.length - 1];
  return {
    from: Math.floor(first / MINUTE_MS) * MINUTE_MS,
    to: Math.ceil((last + 1) / MINUTE_MS) * MINUTE_MS,
  };
}
