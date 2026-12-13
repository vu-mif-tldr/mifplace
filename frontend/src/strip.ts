// The pixels of the strip along the top of the canvas page (PixelStrip.vue), without any DOM.
// The strip is the ground of the top bar: the sign, the name, the count and the account menu
// stand on it, and the pixels keep out of their way. Around each of them (a hole) a cell must
// leave a gap of GAP cells; next to the gap fewer pixels show, and FADE cells further on as
// many as anywhere. They also thin out downwards, hanging from the top edge, so the strip ends
// softly on the page. Always the same pattern (a fixed seed): only the holes decide which of
// its pixels show.

import { STRIP_SIDE_MAX_COLUMNS } from './layout';

// A rectangle the pixels keep away from, in cells from the top left corner of the strip
export type Hole = { left: number; top: number; right: number; bottom: number };

export type StripPixel = { x: number; y: number; color: string; delay: string };

// The most rows a strip has (layout.ts, stripRows)
export const STRIP_MAX_ROWS = 5;

// How many of the cells far from any hole have a pixel, in the top row
export const DENSITY = 0.8;
// The bottom row has this much less of them than the top one
export const THIN_DOWN = 0.45;
// The least bare ground between a pixel and a hole, cells
export const GAP = 0.2;
// Right after the gap this share of the pixels shows, all of them FADE cells further on
export const NEAR = 0.4;
export const FADE = 1.5;

const COLORS = [
  '#FFD635',
  '#2F7FE0',
  '#E4002B',
  '#FFFFFF',
  '#51E9F4',
  '#FF99AA',
  '#7EED56',
  '#FF6A13',
  '#811E9F',
  '#00A368',
];

let seed = 11;
function random() {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
}

// Column by column, so a wider screen adds columns at the end and keeps the ones before. Each
// cell has a chance (a pixel shows where it is under the density there), a colour and the delay
// of its pop-in: row by row, left to right, a little at random.
type Cell = { chance: number; color: string; delay: string };
const PATTERN: Cell[][] = Array.from({ length: STRIP_SIDE_MAX_COLUMNS }, (_, x) =>
  Array.from({ length: STRIP_MAX_ROWS }, (_, y) => ({
    chance: random(),
    color: COLORS[Math.floor(random() * COLORS.length)],
    delay: `${(y * 0.06 + (x % 50) * 0.012 + random() * 0.08).toFixed(2)}s`,
  }))
);

// The bare ground between cell (x, y) and the nearest hole, in cells; 0 where they overlap,
// Infinity without holes
export function holeDistance(x: number, y: number, holes: readonly Hole[]): number {
  let nearest = Infinity;
  for (const hole of holes) {
    const dx = Math.max(hole.left - (x + 1), 0, x - hole.right);
    const dy = Math.max(hole.top - (y + 1), 0, y - hole.bottom);
    nearest = Math.min(nearest, Math.hypot(dx, dy));
  }
  return nearest;
}

// How many of the cells have a pixel this far from the nearest hole, in row y of rows
export function density(distance: number, y: number, rows: number): number {
  if (distance < GAP) return 0;
  const down = rows > 1 ? 1 - (THIN_DOWN * y) / (rows - 1) : 1;
  const away = Math.min(1, NEAR + ((1 - NEAR) * (distance - GAP)) / FADE);
  return DENSITY * down * away;
}

// The pixels of a strip of this many columns and rows, around these holes
export function stripPixels(columns: number, rows: number, holes: readonly Hole[]): StripPixel[] {
  const pixels: StripPixel[] = [];
  for (let x = 0; x < Math.min(columns, PATTERN.length); x++) {
    for (let y = 0; y < Math.min(rows, STRIP_MAX_ROWS); y++) {
      const { chance, color, delay } = PATTERN[x][y];
      if (chance < density(holeDistance(x, y, holes), y, rows)) pixels.push({ x, y, color, delay });
    }
  }
  return pixels;
}
