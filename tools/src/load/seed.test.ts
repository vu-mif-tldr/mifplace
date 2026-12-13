import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { MifDb, openDb } from '@mifplace/db';
import { parseSeed, random, seedLoadDb } from './seed.js';

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mifplace-load-'));
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

const NOW = 1_800_000_000_000;

function read(file: string) {
  const db = openDb(file);
  try {
    const mif = new MifDb(db);
    return {
      size: mif.getCanvasSize(),
      users: db.prepare('SELECT id, clerk_user_id, email FROM users WHERE id > 0').all(),
      events: db.prepare('SELECT * FROM events ORDER BY id').all() as Array<{
        user_id: number;
        color_id: number;
        position: number;
        timestamp: number;
      }>,
      colors: mif.getPalette().map(({ id }) => id),
    };
  } finally {
    db.close();
  }
}

describe('seedLoadDb', () => {
  test('the load-test users and a fully painted canvas', () => {
    const file = path.join(dir, 'load.db');
    const ids = seedLoadDb(file, { users: 3, events: 40, width: 4, height: 5, now: NOW });
    const { size, users, events, colors } = read(file);

    expect(size).toEqual({ width: 4, height: 5 });
    expect(users).toEqual([
      { id: ids[0], clerk_user_id: 'load_0', email: 'load-0@vu.lt' },
      { id: ids[1], clerk_user_id: 'load_1', email: 'load-1@vu.lt' },
      { id: ids[2], clerk_user_id: 'load_2', email: 'load-2@vu.lt' },
    ]);
    expect(events).toHaveLength(40);
    // The first 20 events paint every cell once
    expect(events.slice(0, 20).map((e) => e.position)).toEqual([...Array(20).keys()]);
    for (const event of events) {
      expect(ids).toContain(event.user_id);
      expect(colors).toContain(event.color_id);
      expect(event.position).toBeLessThan(20);
    }
  });

  test('the log ends ten minutes before now, oldest first, so nobody is cooling down', () => {
    const file = path.join(dir, 'load.db');
    seedLoadDb(file, { users: 2, events: 10, width: 2, height: 2, now: NOW });
    const times = read(file).events.map((e) => e.timestamp);
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(Math.max(...times)).toBeLessThanOrEqual(NOW - 10 * 60 * 1000);
  });

  test('the same options give the same canvas, and replace an existing file', () => {
    const a = path.join(dir, 'a.db');
    const b = path.join(dir, 'b.db');
    fs.writeFileSync(b, 'not a database');
    seedLoadDb(a, { users: 5, events: 50, width: 3, height: 3, now: NOW });
    seedLoadDb(b, { users: 5, events: 50, width: 3, height: 3, now: NOW });
    expect(read(b).events).toEqual(read(a).events);
    // One file, checkpointed: it can be copied without its WAL
    expect(fs.existsSync(`${a}-wal`) ? fs.statSync(`${a}-wal`).size : 0).toBe(0);
  });
});

describe('random', () => {
  test('numbers in [0, 1), the same for the same seed', () => {
    const a = random(1);
    const b = random(1);
    const numbers = Array.from({ length: 100 }, () => a());
    expect(numbers).toEqual(Array.from({ length: 100 }, () => b()));
    expect(numbers.every((n) => n >= 0 && n < 1)).toBe(true);
    expect(new Set(numbers).size).toBe(100);
  });
});

describe('parseSeed', () => {
  test('users, events and the canvas size', () => {
    expect(parseSeed('2000,1000000,128x128')).toEqual({
      users: 2000,
      events: 1_000_000,
      width: 128,
      height: 128,
    });
    expect(parseSeed(' 1,0,1x1 ')).toEqual({ users: 1, events: 0, width: 1, height: 1 });
  });

  test('anything else stops the server', () => {
    for (const text of [
      '',
      '2000,1000000',
      '2000,1e6,128x128',
      '0,10,4x4',
      '5,10,0x4',
      'a,b,cxd',
    ]) {
      expect(() => parseSeed(text)).toThrow(/LOAD_SEED/);
    }
  });
});
