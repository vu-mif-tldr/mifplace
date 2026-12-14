import { describe, expect, it, vi } from 'vitest';
import type { HistoryPage } from '@mifplace/shared';
import { HistoryChangedError } from './api';
import {
  HistoryLog,
  MAX_PAUSE_PLAYED_S,
  Replay,
  SPEEDS_MS,
  Timeline,
  UNPAINTED,
  countUpTo,
  defaultSpeed,
  fromDateTimeInput,
  loadHistory,
  toDateTimeInput,
  wholePeriod,
} from './timelapse';

const T0 = Date.UTC(2026, 11, 1, 10, 0, 0);
const MINUTE = 60_000;

// A page of events given as [position, colorId, time]; the deltas are worked out from `after`
function page(
  after: { eventId: number; timestamp: number },
  events: [number, number, number][],
  lastEventId?: number
): HistoryPage {
  let previous = after.timestamp;
  const timeDeltas = events.map(([, , time]) => {
    const delta = time - previous;
    previous = time;
    return delta;
  });
  const eventId = after.eventId + events.length;
  return {
    positions: events.map(([position]) => position),
    colorIds: events.map(([, colorId]) => colorId),
    timeDeltas,
    eventId,
    timestamp: previous,
    lastEventId: lastEventId ?? eventId,
  };
}

function logOf(events: [number, number, number][]) {
  const log = new HistoryLog();
  log.append(page(log.checkpoint, events));
  return log;
}

describe('HistoryLog', () => {
  it('keeps the events of the pages as columns, the checkpoint at the last one', () => {
    const log = new HistoryLog();
    log.append(
      page(
        log.checkpoint,
        [
          [0, 1, T0],
          [5, 2, T0 + 1000],
        ],
        3
      )
    );
    log.append(page(log.checkpoint, [[7, 3, T0 + 4000]]));
    expect(log.length).toBe(3);
    expect([...log.positions.subarray(0, 3)]).toEqual([0, 5, 7]);
    expect([...log.colorIds.subarray(0, 3)]).toEqual([1, 2, 3]);
    expect([...log.times.subarray(0, 3)]).toEqual([T0, T0 + 1000, T0 + 4000]);
    expect(log.checkpoint).toEqual({ eventId: 3, timestamp: T0 + 4000 });
    expect(log.lastEventId).toBe(3);
  });

  it('never lets the time go back: an older event takes the time of the one before', () => {
    const log = logOf([
      [0, 1, T0 + 5000],
      [1, 1, T0 + 2000],
      [2, 1, T0 + 6000],
    ]);
    expect([...log.times.subarray(0, 3)]).toEqual([T0 + 5000, T0 + 5000, T0 + 6000]);
    // The checkpoint keeps the real time of the last event: the server checks it
    expect(log.checkpoint.timestamp).toBe(T0 + 6000);
  });

  it('grows past its first capacity and forgets everything on reset', () => {
    const log = new HistoryLog();
    const events: [number, number, number][] = [];
    for (let i = 0; i < 3000; i++) events.push([i % 100, i % 16, T0 + i]);
    log.append(page(log.checkpoint, events));
    expect(log.length).toBe(3000);
    expect(log.positions[2999]).toBe(99);
    expect(log.times[2999]).toBe(T0 + 2999);
    log.reset();
    expect(log.length).toBe(0);
    expect(log.checkpoint).toEqual({ eventId: 0, timestamp: 0 });
    expect(log.generation).toBe(1);
  });

  it('gives its events as columns, and takes them back from such columns', () => {
    const log = logOf([
      [0, 1, T0],
      [5, 2, T0 + 1000],
      [7, 3, T0 + 4000],
    ]);
    const [head, tail] = [log.slice(0, 2), log.slice(2, 3)];
    expect([...head.positions]).toEqual([0, 5]);
    expect([...tail.times]).toEqual([T0 + 4000]);
    // Copies: the log may grow over them
    head.positions[0] = 99;
    expect(log.positions[0]).toBe(0);

    const copy = new HistoryLog();
    copy.restore([log.slice(0, 2), tail], log.checkpoint, log.lastEventId);
    expect(copy.length).toBe(3);
    expect([...copy.positions.subarray(0, 3)]).toEqual([0, 5, 7]);
    expect([...copy.times.subarray(0, 3)]).toEqual([T0, T0 + 1000, T0 + 4000]);
    expect(copy.checkpoint).toEqual(log.checkpoint);
    // Restored, it goes on from the checkpoint like the log it came from
    copy.append(page(copy.checkpoint, [[9, 4, T0 + 5000]]));
    expect(copy.length).toBe(4);
    expect(copy.times[3]).toBe(T0 + 5000);
  });
});

describe('loadHistory', () => {
  // A server with these events, two per page
  function server(events: [number, number, number][]) {
    return vi.fn(async (after: { eventId: number; timestamp: number }) =>
      page(after, events.slice(after.eventId, after.eventId + 2), events.length)
    );
  }
  const events: [number, number, number][] = [
    [0, 1, T0],
    [1, 2, T0 + 1000],
    [2, 3, T0 + 2000],
    [3, 4, T0 + 3000],
    [4, 5, T0 + 4000],
  ];

  it('reads page after page up to the newest event and reports the progress', async () => {
    const log = new HistoryLog();
    const fetchPage = server(events);
    const progress = vi.fn();
    await loadHistory(log, fetchPage, progress);
    expect(log.length).toBe(5);
    expect(fetchPage).toHaveBeenCalledTimes(3);
    expect(progress.mock.calls).toEqual([
      [2, 5],
      [4, 5],
      [5, 5],
    ]);
  });

  it('reads only what is new the next time', async () => {
    const log = new HistoryLog();
    await loadHistory(log, server(events.slice(0, 3)));
    const fetchPage = server(events);
    await loadHistory(log, fetchPage);
    expect(fetchPage.mock.calls[0][0]).toEqual({ eventId: 3, timestamp: T0 + 2000 });
    expect(log.length).toBe(5);
    expect([...log.positions.subarray(0, 5)]).toEqual([0, 1, 2, 3, 4]);
  });

  it('stops at an empty page', async () => {
    const log = new HistoryLog();
    const fetchPage = vi.fn(async () => page(log.checkpoint, [], 10));
    await loadHistory(log, fetchPage);
    expect(fetchPage).toHaveBeenCalledTimes(1);
    expect(log.length).toBe(0);
  });

  it('reads the log from the start only once', async () => {
    const log = new HistoryLog();
    await loadHistory(log, server(events.slice(0, 2)));
    const fetchPage = vi.fn(async (): Promise<HistoryPage> => {
      throw new HistoryChangedError();
    });
    await expect(loadHistory(log, fetchPage)).rejects.toBeInstanceOf(HistoryChangedError);
    expect(fetchPage).toHaveBeenCalledTimes(2);
    expect(fetchPage.mock.calls[1]).toEqual([{ eventId: 0, timestamp: 0 }]);
  });

  it('after a restart the log holds only the events of the new log', async () => {
    const log = new HistoryLog();
    await loadHistory(log, server(events.slice(0, 2)));
    let changed = true;
    const fresh = server([[9, 9, T0 + 9000]]);
    await loadHistory(log, async (after) => {
      if (changed) {
        changed = false;
        throw new HistoryChangedError();
      }
      return fresh(after);
    });
    expect(log.length).toBe(1);
    expect(log.positions[0]).toBe(9);
  });

  it('passes other failures on', async () => {
    const log = new HistoryLog();
    const failure = new Error('Could not load the history');
    await expect(
      loadHistory(log, async () => {
        throw failure;
      })
    ).rejects.toBe(failure);
  });
});

describe('countUpTo', () => {
  const times = [10, 20, 20, 30];
  it('counts the times at most t, or below t when strict', () => {
    expect(countUpTo(times, 4, 5)).toBe(0);
    expect(countUpTo(times, 4, 20)).toBe(3);
    expect(countUpTo(times, 4, 20, true)).toBe(1);
    expect(countUpTo(times, 4, 99)).toBe(4);
    // Only the first `length` times count
    expect(countUpTo(times, 2, 99)).toBe(2);
  });
});

describe('Timeline', () => {
  const speed = MINUTE; // a minute of the log a second
  const longest = speed * MAX_PAUSE_PLAYED_S;

  it('starts with the events before the period applied and ends with those in it', () => {
    const log = logOf([
      [0, 1, T0 - MINUTE],
      [1, 1, T0],
      [2, 1, T0 + 1000],
      [3, 1, T0 + 2 * MINUTE],
    ]);
    const line = new Timeline(log, T0, T0 + MINUTE, speed);
    expect(line.start).toBe(1);
    expect(line.end).toBe(3);
    expect(line.eventsAt(0)).toBe(2);
    expect(line.eventsAt(line.duration)).toBe(3);
  });

  it('plays the time between the events, pauses cut to MAX_PAUSE_PLAYED_S', () => {
    const log = logOf([
      [0, 1, T0 + 1000],
      [1, 1, T0 + 3000],
      // A night later
      [2, 1, T0 + 8 * 60 * MINUTE],
    ]);
    const line = new Timeline(log, T0, T0 + 9 * 60 * MINUTE, speed);
    expect([...line.at]).toEqual([1000, 3000, 3000 + longest]);
    expect(line.duration).toBe(3000 + longest);
    expect(line.eventsAt(999)).toBe(0);
    expect(line.eventsAt(1000)).toBe(1);
    expect(line.eventsAt(2999)).toBe(1);
    expect(line.eventsAt(3000 + longest)).toBe(3);
  });

  it('finds the playback time and the moment of a frame', () => {
    const log = logOf([
      [0, 1, T0 + 1000],
      [1, 1, T0 + 3000],
    ]);
    const line = new Timeline(log, T0, T0 + MINUTE, speed);
    expect(line.timeOf(0)).toBe(0);
    expect(line.timeOf(1)).toBe(1000);
    expect(line.timeOf(2)).toBe(3000);
    expect(line.timeOf(99)).toBe(3000);
    expect(line.momentOf(0)).toBe(T0);
    expect(line.momentOf(2)).toBe(T0 + 3000);
  });

  it('has nothing to play in a period without events', () => {
    const log = logOf([[0, 1, T0]]);
    const line = new Timeline(log, T0 + MINUTE, T0 + 2 * MINUTE, speed);
    expect(line.duration).toBe(0);
    expect(line.eventsAt(0)).toBe(1);
    expect(line.momentOf(1)).toBe(T0 + MINUTE);
  });
});

describe('defaultSpeed', () => {
  it('picks the slowest speed that plays the period in about a minute', () => {
    // An event every 10 s for 30 minutes: 30 s at a minute a second
    const busy: [number, number, number][] = [];
    for (let t = 0; t < 30 * MINUTE; t += 10_000) busy.push([0, 1, T0 + t]);
    expect(defaultSpeed(logOf(busy), T0, T0 + 30 * MINUTE)).toBe(SPEEDS_MS[0]);

    // An event every 10 s for 5 hours: too long at a minute a second, fine at 10 minutes
    const longer: [number, number, number][] = [];
    for (let t = 0; t < 5 * 60 * MINUTE; t += 10_000) longer.push([0, 1, T0 + t]);
    expect(defaultSpeed(logOf(longer), T0, T0 + 5 * 60 * MINUTE)).toBe(SPEEDS_MS[1]);
  });

  it('takes the fastest when none is fast enough', () => {
    const years: [number, number, number][] = [];
    for (let t = 0; t < 400 * 24 * 60 * MINUTE; t += 30 * MINUTE) years.push([0, 1, T0 + t]);
    const log = logOf(years);
    expect(defaultSpeed(log, T0, T0 + 400 * 24 * 60 * MINUTE)).toBe(
      SPEEDS_MS[SPEEDS_MS.length - 1]
    );
  });
});

describe('Replay', () => {
  const log = logOf([
    [0, 1, T0],
    [1, 2, T0 + 1],
    [0, 3, T0 + 2],
    // Outside a canvas of 4 cells: skipped
    [9, 4, T0 + 3],
  ]);

  it('applies the events forward and starts again from the empty canvas going back', () => {
    const replay = new Replay(log, 4);
    expect([...replay.pixels]).toEqual([UNPAINTED, UNPAINTED, UNPAINTED, UNPAINTED]);
    replay.moveTo(2);
    expect([...replay.pixels]).toEqual([1, 2, UNPAINTED, UNPAINTED]);
    replay.moveTo(4);
    expect([...replay.pixels]).toEqual([3, 2, UNPAINTED, UNPAINTED]);
    expect(replay.applied).toBe(4);
    replay.moveTo(1);
    expect([...replay.pixels]).toEqual([1, UNPAINTED, UNPAINTED, UNPAINTED]);
    replay.moveTo(99);
    expect(replay.applied).toBe(4);
  });
});

describe('the period fields', () => {
  it('turn a moment into a local datetime-local value and back', () => {
    const moment = new Date(2026, 11, 14, 9, 5).getTime();
    expect(toDateTimeInput(moment)).toBe('2026-12-14T09:05');
    expect(fromDateTimeInput('2026-12-14T09:05')).toBe(moment);
    expect(fromDateTimeInput('')).toBeNaN();
  });

  it('cover the whole log in whole minutes', () => {
    const log = logOf([
      [0, 1, T0 + 10_000],
      [0, 1, T0 + 5 * MINUTE + 30_000],
    ]);
    expect(wholePeriod(log)).toEqual({ from: T0, to: T0 + 6 * MINUTE });
    // An event on a whole minute is still inside the period
    expect(wholePeriod(logOf([[0, 1, T0]]))).toEqual({ from: T0, to: T0 + MINUTE });
  });
});
