import { describe, expect, it } from 'vitest';
import { RejectionLog } from './rejections.js';

describe('RejectionLog', () => {
  function logAt() {
    const lines: string[] = [];
    const clock = { now: 0 };
    const log = new RejectionLog(
      (line) => lines.push(line),
      () => clock.now
    );
    return { lines, clock, log };
  }

  it('writes one line with the answer, the request, the limit and the client', () => {
    const { lines, log } = logAt();
    expect(log.log(429, 'POST', '/api/pixels', 'RATE_LIMIT_PIXELS_PER_MINUTE', 'user 7')).toBe(
      true
    );
    expect(lines).toEqual(['Refused 429 POST /api/pixels: RATE_LIMIT_PIXELS_PER_MINUTE, user 7']);
  });

  it('logs a client once a minute per limit', () => {
    const { lines, clock, log } = logAt();
    const refuse = (limit: string, client: string) =>
      log.log(429, 'GET', '/api/palette', limit, client);

    expect(refuse('A', 'ip 1')).toBe(true);
    clock.now = 59_999;
    expect(refuse('A', 'ip 1')).toBe(false);
    // Another client, another limit: their own line
    expect(refuse('A', 'ip 2')).toBe(true);
    expect(refuse('B', 'ip 1')).toBe(true);
    clock.now = 60_000;
    expect(refuse('A', 'ip 1')).toBe(true);
    expect(lines).toHaveLength(4);
  });

  it('cuts a long path', () => {
    const { lines, log } = logAt();
    log.log(413, 'POST', `/${'a'.repeat(500)}`, 'body limit', 'ip 1');
    expect(lines[0]).toBe(`Refused 413 POST /${'a'.repeat(199)}: body limit, ip 1`);
  });

  it('forgets everyone instead of growing without end', () => {
    const { lines, log } = logAt();
    for (let i = 0; i <= 10_000; i += 1) log.log(429, 'GET', '/', 'A', `ip ${i}`);
    // The memory was full at the last one and cleared: the first is logged again
    expect(log.log(429, 'GET', '/', 'A', 'ip 0')).toBe(true);
    expect(lines).toHaveLength(10_002);
  });
});
