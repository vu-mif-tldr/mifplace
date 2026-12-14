// The database of the load test: the schema of the real one, the load-test users of
// accounts.ts, and an event log of a canvas that has been played on for a while, so that the
// start reads a realistic log and every cell is painted.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { MIGRATIONS_DIR, MifDb, loadMigrations, migrate, openDb } from '@mifplace/db';
import { clerkIdOf, emailOf } from './accounts.js';

export interface SeedOptions {
  // Users load_0 … load_<users - 1>
  users: number;
  // Events in the log; the first width × height paint every cell once
  events: number;
  width: number;
  height: number;
  // The newest seeded event is 10 minutes before this, so nobody is in a cooldown
  now?: number;
}

// The pace of the seeded log: 2000 users, a fifth of them placing one pixel a minute, is 400
// pixels a minute, one every 150 ms. A million events are then about 42 hours of play.
const MS_PER_EVENT = 150;
const QUIET_BEFORE_NOW_MS = 10 * 60 * 1000;

// The same numbers every time, so two databases with the same options are the same canvas
export function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    // mulberry32
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// LOAD_SEED of the load server (server.ts): "<users>,<events>,<width>x<height>"
export function parseSeed(text: string): SeedOptions {
  const match = /^(\d+),(\d+),(\d+)x(\d+)$/.exec(text.trim());
  if (!match) throw new Error(`LOAD_SEED must be like 2000,1000000,128x128, not "${text}"`);
  const [users, events, width, height] = match.slice(1).map(Number);
  if (!(users > 0 && width > 0 && height > 0)) {
    throw new Error(`LOAD_SEED needs at least one user and cell: "${text}"`);
  }
  return { users, events, width, height };
}

// Creates the database at file (an existing one is replaced) and fills it. Returns the local
// user ids, index = user number.
export function seedLoadDb(
  file: string,
  { users, events, width, height, now = Date.now() }: SeedOptions
): number[] {
  for (const suffix of ['', '-wal', '-shm']) fs.rmSync(file + suffix, { force: true });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // An empty file is an empty database; openDb wants the file to exist
  fs.writeFileSync(file, '');
  const db = openDb(file);
  try {
    migrate(db, loadMigrations(MIGRATIONS_DIR));
    db.prepare('UPDATE canvas SET width = ?, height = ?').run(width, height);
    const mif = new MifDb(db);
    const colors = mif.getPalette().map(({ id }) => id);
    const cells = width * height;
    const next = random(66);
    const pick = (n: number) => Math.floor(next() * n);

    const ids = db.transaction(() =>
      Array.from({ length: users }, (_, n) => mif.upsertClerkUser(clerkIdOf(n), emailOf(n), now).id)
    )();

    // Straight into the table: appendEvent would check a cooldown and locks for every row
    const insert = db.prepare(
      'INSERT INTO events (user_id, color_id, position, timestamp) VALUES (?, ?, ?, ?)'
    );
    const first = now - QUIET_BEFORE_NOW_MS - events * MS_PER_EVENT;
    db.transaction(() => {
      for (let i = 0; i < events; i++) {
        const position = i < cells ? i : pick(cells);
        insert.run(
          ids[pick(users)],
          colors[pick(colors.length)],
          position,
          first + i * MS_PER_EVENT
        );
      }
    })();
    // One file without a WAL, ready to be copied for every run
    db.pragma('wal_checkpoint(TRUNCATE)');
    return ids;
  } finally {
    db.close();
  }
}
