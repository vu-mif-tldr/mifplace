// A history to show the History mode with (MP-49): a picture of 128 × 128 painted over four
// and a half days, busy by day and quiet at night, with stray pixels that get painted over and
// one raid on the MIF sign that is pushed back. Development only (db:seed:demo, seed-demo.ts).
import * as fs from 'node:fs';
import * as path from 'node:path';
import { MIGRATIONS_DIR, MifDb, loadMigrations, migrate, openDb } from '@mifplace/db';
import { random } from './load/seed.js';

export const DEMO_SIZE = 128;

export interface DemoEvent {
  position: number;
  colorId: number;
  timestamp: number;
}

// The colors of the picture, by their value in the palette (migration 003)
const COLORS = {
  black: '#000000',
  white: '#FFFFFF',
  grey: '#7F7F7F',
  light: '#C3C3C3',
  red: '#ED1C24',
  orange: '#FF7F27',
  yellow: '#FFF200',
  green: '#22B14C',
  blue: '#00A2E8',
  navy: '#3F48CC',
  purple: '#A349A4',
  brown: '#B97A57',
  pink: '#FFAEC9',
  gold: '#FFC90E',
  sky: '#99D9EA',
};
type ColorName = keyof typeof COLORS;

// Letters 5 × 7
const FONT: Record<string, string[]> = {
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  I: ['11111', '00100', '00100', '00100', '00100', '00100', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '6': ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
};

// The cells of a text, `scale` cells per dot of the font
function text(value: string, x0: number, y0: number, scale: number): [number, number][] {
  const cells: [number, number][] = [];
  [...value].forEach((letter, k) =>
    FONT[letter].forEach((row, y) =>
      [...row].forEach((dot, x) => {
        if (dot !== '1') return;
        for (let dy = 0; dy < scale; dy++)
          for (let dx = 0; dx < scale; dx++)
            cells.push([x0 + (k * 6 + x) * scale + dx, y0 + y * scale + dy]);
      })
    )
  );
  return cells;
}

// One part of the picture, painted by its own group of people from `start` (hours from the
// beginning), growing from `from`. `weight` is how many of the painters it has. The parts are
// listed from the bottom up: a part lies over those before it once it has started, and until
// then the parts under it paint those cells too (the grass under the year).
interface Part {
  name: string;
  start: number;
  weight: number;
  from: [number, number];
  cells: Map<number, ColorName>;
}

type Set = (x: number, y: number, color: ColorName) => void;

function parts(next: () => number): Part[] {
  const all: Part[] = [];
  const part = (
    name: string,
    start: number,
    weight: number,
    from: [number, number],
    paint: (set: Set) => void
  ) => {
    const cells = new Map<number, ColorName>();
    paint((x, y, color) => {
      if (x >= 0 && x < DEMO_SIZE && y >= 0 && y < DEMO_SIZE) cells.set(y * DEMO_SIZE + x, color);
    });
    all.push({ name, start, weight, from, cells });
  };

  part('sky', 1, 3, [64, 20], (set) => {
    for (let y = 0; y < 100; y++)
      for (let x = 0; x < DEMO_SIZE; x++) set(x, y, y < 40 ? 'sky' : 'blue');
  });
  part('flag', 0, 4, [10, 12], (set) => {
    for (let y = 8; y < 32; y++)
      for (let x = 6; x < 46; x++) set(x, y, y < 16 ? 'gold' : y < 24 ? 'green' : 'red');
  });
  part('sun', 6, 3, [104, 18], (set) => {
    const ray = Math.PI / 6;
    for (let y = 0; y < 40; y++)
      for (let x = 84; x < 124; x++) {
        const distance = Math.hypot(x - 104, y - 18);
        const angle = Math.atan2(y - 18, x - 104);
        if (distance <= 10) set(x, y, distance <= 7 ? 'yellow' : 'gold');
        else if (distance <= 15 && (Math.round(angle / ray) * ray - angle) ** 2 < 0.01) {
          set(x, y, 'orange');
        }
      }
  });
  part('mountains', 24, 2, [40, 70], (set) => {
    for (let x = 0; x < DEMO_SIZE; x++) {
      const top = Math.min(
        62 + Math.abs(((x + 10) % 44) - 22),
        92 - Math.abs(((x + 30) % 64) - 32)
      );
      for (let y = top; y < 100; y++)
        set(x, y, y < top + 4 ? 'white' : y < top + 14 ? 'light' : 'grey');
    }
  });
  part('grass', 26, 3, [64, 120], (set) => {
    for (let y = 98; y < DEMO_SIZE; y++)
      for (let x = 0; x < DEMO_SIZE; x++) set(x, y, (x * 7 + y * 3) % 11 === 0 ? 'blue' : 'green');
  });
  part('mif', 28, 5, [64, 52], (set) => {
    for (let y = 40; y < 66; y++) for (let x = 34; x < 94; x++) set(x, y, 'navy');
    for (const [x, y] of text('MIF', 38, 43, 3)) set(x, y, 'white');
  });
  part('tree', 50, 2, [18, 110], (set) => {
    for (let y = 84; y < 116; y++) for (let x = 15; x < 20; x++) set(x, y, 'brown');
    for (let y = 62; y < 92; y++)
      for (let x = 2; x < 34; x++)
        if (Math.hypot((x - 17) / 1.1, y - 77) < 14) set(x, y, next() < 0.15 ? 'red' : 'green');
  });
  part('heart', 54, 2, [104, 112], (set) => {
    for (let y = 88; y < 126; y++)
      for (let x = 86; x < 126; x++) {
        const u = (x - 106) / 13;
        const v = (108 - y) / 13;
        if ((u * u + v * v - 1) ** 3 - u * u * v ** 3 <= 0) set(x, y, 'pink');
      }
  });
  part('year', 76, 2, [64, 112], (set) => {
    for (const [x, y] of text('2026', 40, 104, 2)) set(x, y, 'black');
  });
  return all;
}

// The raid: on the evening of the third day, about 700 purple pixels on the right half of the
// MIF sign, painted over by the sign's group afterwards
const RAID_AT_HOURS = 57;
const RAID_SHARE = 0.55;
// Stray pixels anywhere, in any color
const STRAY_SHARE = 0.04;
// How long a group takes to notice that its cells were painted over: the raid stays up for the
// evening, a stray pixel for a while
const RAID_NOTICED_AFTER_MS = 3 * 3_600_000;
const STRAY_NOTICED_AFTER_MS = [20 * 60_000, 90 * 60_000];

// How many pixels a minute at a local time: lectures with busy breaks, the evening, nights
function perMinute(date: Date): number {
  const hour = date.getHours() + date.getMinutes() / 60;
  if (hour < 1) return 4;
  if (hour < 8) return 0.3;
  if (hour < 10) return 6;
  if (hour < 17) return hour % 1.5 < 0.25 ? 22 : 9;
  if (hour < 22) return 18;
  return 10;
}

// The period of the demo: from 09:00 four days before the day of `now` to ten minutes before
// `now`, so the history ends just before the page opens
export function demoPeriod(now: number): { begin: number; end: number } {
  const end = now - 10 * 60_000;
  const day = new Date(end);
  const begin = new Date(day.getFullYear(), day.getMonth(), day.getDate() - 4, 9).getTime();
  return { begin, end };
}

// The events of the demo, in log order. The same numbers every time for the same period.
// `palette` maps a color value to its id.
export function demoHistory(
  palette: { id: number; color: string }[],
  begin: number,
  end: number
): DemoEvent[] {
  const ids = Object.fromEntries(
    Object.entries(COLORS).map(([name, value]) => {
      const found = palette.find(({ color }) => color.toUpperCase() === value);
      if (!found) throw new Error(`The palette has no ${value} (${name}) for the demo picture`);
      return [name, found.id];
    })
  ) as Record<ColorName, number>;

  const next = random(2026);
  const all = parts(next);
  const cells = DEMO_SIZE * DEMO_SIZE;

  // Whose a cell is at a time: the top part that has it and has started
  const owner = (position: number, hours: number): Part | undefined => {
    for (let i = all.length - 1; i >= 0; i--) {
      if (all[i].start <= hours && all[i].cells.has(position)) return all[i];
    }
    return undefined;
  };
  // Each part paints its cells from its starting point outwards, a little ragged
  const queues = new Map<Part, number[]>();
  for (const part of all) {
    const order = new Map<number, number>();
    for (const position of part.cells.keys()) {
      const x = position % DEMO_SIZE;
      const y = Math.floor(position / DEMO_SIZE);
      order.set(position, Math.hypot(x - part.from[0], y - part.from[1]) + next() * 10);
    }
    queues.set(
      part,
      [...order.keys()].sort((a, b) => order.get(a)! - order.get(b)!)
    );
  }

  const canvas = new Int32Array(cells).fill(-1);
  const events: DemoEvent[] = [];
  const raid: number[] = [];
  let raided = false;
  // Cells painted over, put back into their part's queue once noticed
  const noticed: { at: number; position: number; part: Part }[] = [];

  for (let t = begin; ;) {
    t += (-Math.log(1 - next()) / perMinute(new Date(t))) * 60_000;
    if (t >= end) break;
    const hours = (t - begin) / 3_600_000;
    for (let i = noticed.length - 1; i >= 0; i--) {
      const { at, position, part } = noticed[i];
      if (at > t) continue;
      const queue = queues.get(part)!;
      queue.splice(Math.min(queue.length, Math.floor(next() * 40)), 0, position);
      noticed.splice(i, 1);
    }

    if (!raided && hours >= RAID_AT_HOURS) {
      raided = true;
      for (let y = 40; y < 66; y++)
        for (let x = 60; x < 94; x++)
          if (Math.hypot(x - 80, y - 53) < 16) raid.push(y * DEMO_SIZE + x);
      raid.sort(() => next() - 0.5);
    }

    let position: number;
    let colorId: number;
    const roll = next();
    if (raid.length > 0 && roll < RAID_SHARE) {
      position = raid.pop()!;
      colorId = ids.purple;
    } else if (roll < STRAY_SHARE) {
      position = Math.floor(next() * cells);
      colorId = palette[Math.floor(next() * palette.length)].id;
    } else {
      const open = all.filter((part) => part.start <= hours && queues.get(part)!.length > 0);
      if (open.length === 0) continue;
      let pick = next() * open.reduce((sum, part) => sum + part.weight, 0);
      const part = open.find((candidate) => (pick -= candidate.weight) < 0) ?? open[0];
      // Not the cells a part above has taken by now
      const queue = queues.get(part)!;
      let mine: number | undefined;
      while (queue.length > 0 && mine === undefined) {
        const candidate = queue.shift()!;
        if (owner(candidate, hours) === part) mine = candidate;
      }
      if (mine === undefined) continue;
      position = mine;
      colorId = ids[part.cells.get(position)!];
    }
    if (canvas[position] === colorId) continue;
    canvas[position] = colorId;
    events.push({ position, colorId, timestamp: Math.round(t) });

    // A cell painted over after its part got there is repaired once the part notices
    const part = owner(position, hours);
    if (part && ids[part.cells.get(position)!] !== colorId) {
      const [shortest, longest] = STRAY_NOTICED_AFTER_MS;
      const delay =
        colorId === ids.purple && raided
          ? RAID_NOTICED_AFTER_MS
          : shortest + next() * (longest - shortest);
      noticed.push({ at: t + delay, position, part });
    }
  }
  return events;
}

// Creates a new database at `file` with the demo history as events of user 0 (the system
// user). An existing file is replaced only with `replace`, so the database of the app is never
// overwritten by mistake. Returns the number of events.
export function seedDemoDb(file: string, { now = Date.now(), replace = false } = {}): number {
  if (fs.existsSync(file) && !replace) {
    throw new Error(`${file} exists; pass --replace to make the demo there again`);
  }
  for (const suffix of ['', '-wal', '-shm']) fs.rmSync(file + suffix, { force: true });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // An empty file is an empty database; openDb wants the file to exist
  fs.writeFileSync(file, '');
  const db = openDb(file);
  try {
    migrate(db, loadMigrations(MIGRATIONS_DIR));
    const mif = new MifDb(db);
    const { width, height } = mif.getCanvasSize();
    if (width !== DEMO_SIZE || height !== DEMO_SIZE) {
      throw new Error(`The demo is drawn for ${DEMO_SIZE}x${DEMO_SIZE}, not ${width}x${height}`);
    }
    const { begin, end } = demoPeriod(now);
    const events = demoHistory(mif.getPalette(), begin, end);
    // Straight into the table: appendEvent would check the cooldown and the locks every time
    const insert = db.prepare(
      'INSERT INTO events (user_id, color_id, position, timestamp) VALUES (0, ?, ?, ?)'
    );
    db.transaction(() => {
      for (const { position, colorId, timestamp } of events) {
        insert.run(colorId, position, timestamp);
      }
    })();
    db.pragma('wal_checkpoint(TRUNCATE)');
    return events.length;
  } finally {
    db.close();
  }
}
