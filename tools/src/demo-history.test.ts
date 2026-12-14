import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { MifDb, openDb } from '@mifplace/db';
import { DEMO_SIZE, demoHistory, demoPeriod, seedDemoDb } from './demo-history.js';

// The palette of migration 003
const PALETTE = [
  '#000000',
  '#FFFFFF',
  '#7F7F7F',
  '#C3C3C3',
  '#880015',
  '#ED1C24',
  '#FF7F27',
  '#FFF200',
  '#22B14C',
  '#00A2E8',
  '#3F48CC',
  '#A349A4',
  '#B97A57',
  '#FFAEC9',
  '#FFC90E',
  '#99D9EA',
].map((color, id) => ({ id, color }));
const PURPLE = 11;
const NAVY = 10;
const WHITE = 1;
const BLACK = 0;
const GREEN = 8;
const GOLD = 14;

const NOW = new Date(2026, 11, 14, 20, 0).getTime();
const { begin, end } = demoPeriod(NOW);
const events = demoHistory(PALETTE, begin, end);

// The canvas after the events: color id per cell, -1 unpainted
function paint(upTo = events.length) {
  const canvas = new Int32Array(DEMO_SIZE * DEMO_SIZE).fill(-1);
  for (const { position, colorId } of events.slice(0, upTo)) canvas[position] = colorId;
  return canvas;
}
const at = (canvas: Int32Array, x: number, y: number) => canvas[y * DEMO_SIZE + x];
const hoursAfterBegin = (hours: number) =>
  events.findIndex((e) => e.timestamp >= begin + hours * 3_600_000);

describe('demoPeriod', () => {
  test('from 09:00 four days before to ten minutes before now', () => {
    expect(new Date(begin)).toEqual(new Date(2026, 11, 10, 9, 0));
    expect(end).toBe(NOW - 10 * 60_000);
  });
});

describe('demoHistory', () => {
  test('is the same every time for the same period', () => {
    expect(demoHistory(PALETTE, begin, end)).toEqual(events);
  });

  test('a log of the period in time order, with cells and colors of the canvas', () => {
    expect(events.length).toBeGreaterThan(15_000);
    expect(events[0].timestamp).toBeGreaterThanOrEqual(begin);
    expect(events[events.length - 1].timestamp).toBeLessThan(end);
    for (let i = 1; i < events.length; i++) {
      expect(events[i].timestamp).toBeGreaterThanOrEqual(events[i - 1].timestamp);
    }
    for (const { position, colorId } of events) {
      expect(position).toBeGreaterThanOrEqual(0);
      expect(position).toBeLessThan(DEMO_SIZE * DEMO_SIZE);
      expect(colorId).toBeGreaterThanOrEqual(0);
      expect(colorId).toBeLessThan(PALETTE.length);
    }
  });

  test('ends with the whole picture painted: the MIF sign repaired after the raid', () => {
    const canvas = paint();
    expect(canvas.includes(-1)).toBe(false);
    // The sign: navy with the white M
    expect(at(canvas, 35, 41)).toBe(NAVY);
    expect(at(canvas, 38, 43)).toBe(WHITE);
    expect(at(canvas, 80, 53)).not.toBe(PURPLE);
  });

  test('is busier by day than at night', () => {
    const count = (fromHour: number, toHour: number) =>
      events.filter(({ timestamp }) => {
        const hour = new Date(timestamp).getHours();
        return hour >= fromHour && hour < toHour;
      }).length;
    expect(count(12, 16)).toBeGreaterThan(10 * count(3, 7));
  });

  test('has a raid on the sign on the third evening that shows for a while', () => {
    const purple = events.filter(
      ({ position, colorId }) =>
        colorId === PURPLE &&
        Math.hypot((position % DEMO_SIZE) - 80, Math.floor(position / DEMO_SIZE) - 53) < 16
    );
    // A stray purple pixel now and then; the raid itself in the evening of 12 December
    const evening = purple.filter(
      ({ timestamp }) =>
        timestamp >= new Date(2026, 11, 12, 18).getTime() &&
        timestamp < new Date(2026, 11, 13).getTime()
    );
    expect(evening.length).toBeGreaterThan(600);
    // While it lasts the sign is half purple; at the end none of it is left (the test above)
    const largest = Math.max(
      ...[57.5, 58, 58.5, 59, 59.5, 60].map(
        (hours) => paint(hoursAfterBegin(hours)).filter((color) => color === PURPLE).length
      )
    );
    expect(largest).toBeGreaterThan(300);
  });

  test('lays the later parts over the earlier ones, and leaves no hole for those to come', () => {
    // The evening of the raid: the flag from the first day is still over the sky, and the grass
    // is painted where the year goes on the fourth day
    const evening = paint(hoursAfterBegin(59));
    expect(at(evening, 10, 10)).toBe(GOLD);
    expect(evening.includes(-1)).toBe(false);
    expect(at(evening, 42, 104)).toBe(GREEN);
    expect(at(paint(), 42, 104)).toBe(BLACK);
  });

  test('stops when the palette lacks a color of the picture', () => {
    expect(() => demoHistory(PALETTE.slice(0, 8), begin, end)).toThrow(/no #22B14C/);
  });
});

describe('seedDemoDb', () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mifplace-demo-'));
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  test('makes a new database with the demo as events of user 0', () => {
    const file = path.join(dir, 'demo.db');
    expect(seedDemoDb(file, { now: NOW })).toBe(events.length);
    const db = openDb(file);
    try {
      const rows = db
        .prepare('SELECT user_id, color_id, position, timestamp FROM events ORDER BY id')
        .all();
      expect(rows).toHaveLength(events.length);
      expect(rows[0]).toEqual({
        user_id: 0,
        color_id: events[0].colorId,
        position: events[0].position,
        timestamp: events[0].timestamp,
      });
      expect(new MifDb(db).getCanvasSize()).toEqual({ width: DEMO_SIZE, height: DEMO_SIZE });
    } finally {
      db.close();
    }
  });

  test('does not touch an existing file unless asked to replace it', () => {
    const file = path.join(dir, 'app.db');
    fs.writeFileSync(file, 'the database of the app');
    expect(() => seedDemoDb(file, { now: NOW })).toThrow(/--replace/);
    expect(fs.readFileSync(file, 'utf8')).toBe('the database of the app');

    seedDemoDb(file, { now: NOW, replace: true });
    const db = openDb(file);
    try {
      expect(db.prepare('SELECT count(*) AS n FROM events').get()).toEqual({ n: events.length });
    } finally {
      db.close();
    }
  });
});
