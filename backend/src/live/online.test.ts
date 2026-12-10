import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OnlineAnnouncer } from './online.js';

const online = (count: number) => `{"type":"online","count":${count}}`;

describe('OnlineAnnouncer', () => {
  let count = 0;
  let sent: [string, string][] = [];
  let announcer: OnlineAnnouncer<string>;

  beforeEach(() => {
    vi.useFakeTimers();
    count = 0;
    sent = [];
    announcer = new OnlineAnnouncer(
      { intervalMs: 1000 },
      () => count,
      (page, data) => sent.push([page, data])
    );
  });
  afterEach(() => {
    announcer.close();
    vi.useRealTimers();
  });

  it('tells a page that joins the count at once', () => {
    count = 1;
    announcer.joined('a');
    expect(sent).toEqual([['a', online(1)]]);
  });

  it('tells the others once per interval, however many changes came', () => {
    count = 1;
    announcer.joined('a');
    count = 2;
    announcer.joined('b');
    count = 3;
    announcer.joined('c');
    sent = [];
    vi.advanceTimersByTime(999);
    expect(sent).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(sent).toEqual([
      ['a', online(3)],
      ['b', online(3)],
    ]);
  });

  // MP-161: the first announcement went to everyone, the page that had just been told included
  it('does not tell a page the count it was told when it joined', () => {
    count = 1;
    announcer.joined('a');
    vi.advanceTimersByTime(1000);
    count = 2;
    announcer.joined('b');
    vi.advanceTimersByTime(1000);
    expect(sent).toEqual([
      ['a', online(1)],
      ['b', online(2)],
      ['a', online(2)],
    ]);
  });

  it('tells the others when a page leaves, and not the page that left', () => {
    count = 2;
    announcer.joined('a');
    announcer.joined('b');
    vi.advanceTimersByTime(1000);
    sent = [];
    count = 1;
    announcer.left('b');
    vi.advanceTimersByTime(1000);
    expect(sent).toEqual([['a', online(1)]]);
  });

  it('sends nothing when the count is back where it was', () => {
    count = 2;
    announcer.joined('a');
    announcer.joined('b');
    vi.advanceTimersByTime(1000);
    sent = [];
    count = 3;
    announcer.joined('c');
    count = 2;
    announcer.left('c');
    vi.advanceTimersByTime(1000);
    expect(sent).toEqual([['c', online(3)]]);
  });

  it('sends nothing after close', () => {
    count = 1;
    announcer.joined('a');
    announcer.close();
    sent = [];
    count = 2;
    announcer.joined('b');
    vi.advanceTimersByTime(5000);
    expect(sent).toEqual([]);
  });
});
