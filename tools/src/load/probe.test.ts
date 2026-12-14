import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { dbBytes, fileBytes, startProbe, type Sample } from './probe.js';

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mifplace-probe-'));
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('dbBytes', () => {
  test('the database and its WAL together', () => {
    const file = path.join(dir, 'x.db');
    fs.writeFileSync(file, Buffer.alloc(100));
    expect(dbBytes(file)).toBe(100);
    fs.writeFileSync(`${file}-wal`, Buffer.alloc(30));
    expect(dbBytes(file)).toBe(130);
  });

  test('0 for a file that is not there', () => {
    expect(fileBytes(path.join(dir, 'missing'))).toBe(0);
    expect(dbBytes(path.join(dir, 'missing.db'))).toBe(0);
  });
});

describe('startProbe', () => {
  test('the bytes queued for WebSockets from the given function', async () => {
    const samples: Sample[] = [];
    const stop = startProbe(
      path.join(dir, 'x.db'),
      (s) => samples.push(s),
      20,
      () => ({ buffered: 4096, bufferedMemory: 1024 })
    );
    await new Promise((resolve) => setTimeout(resolve, 60));
    stop();
    expect(samples[0].wsBuffered).toBe(4096);
    expect(samples[0].wsMemory).toBe(1024);
  });

  test('a sample every interval until stopped', async () => {
    const file = path.join(dir, 'x.db');
    fs.writeFileSync(file, Buffer.alloc(10));
    const samples: Sample[] = [];
    const stop = startProbe(file, (s) => samples.push(s), 30);
    await new Promise((resolve) => setTimeout(resolve, 100));
    stop();
    const count = samples.length;
    expect(count).toBeGreaterThanOrEqual(2);
    const [first] = samples;
    expect(first.dbBytes).toBe(10);
    expect(first.rss).toBeGreaterThan(0);
    expect(first.heapUsed).toBeGreaterThan(0);
    expect(first.external).toBeGreaterThan(0);
    expect(first.arrayBuffers).toBeGreaterThanOrEqual(0);
    expect(first.wsBuffered).toBe(0);
    expect(first.wsMemory).toBe(0);
    expect(first.cpu).toBeGreaterThanOrEqual(0);
    expect(first.lagP99).toBeGreaterThanOrEqual(0);
    expect(first.lagMax).toBeGreaterThanOrEqual(first.lagP50);
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(samples).toHaveLength(count);
  });
});
