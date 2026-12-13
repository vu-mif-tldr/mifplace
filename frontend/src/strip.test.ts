import {
  DENSITY,
  GAP,
  STRIP_MAX_ROWS,
  density,
  holeDistance,
  stripPixels,
  type Hole,
} from './strip';

const hole = (left: number, top: number, right: number, bottom: number): Hole => ({
  left,
  top,
  right,
  bottom,
});

describe('holeDistance', () => {
  it('is the bare ground between a cell and the nearest hole, 0 where they overlap', () => {
    const holes = [hole(2, 1, 4, 3)];
    expect(holeDistance(2, 1, holes)).toBe(0);
    // Cell 5 starts 1 cell right of the hole's right edge at 4
    expect(holeDistance(5, 1, holes)).toBe(1);
    // Cell 0 ends at 1, a cell left of the hole
    expect(holeDistance(0, 2, holes)).toBe(1);
    // Diagonally off a corner
    expect(holeDistance(5, 4, holes)).toBeCloseTo(Math.SQRT2);
    expect(holeDistance(0, 0, [])).toBe(Infinity);
  });
});

describe('density', () => {
  it('is none within the gap, fewer next to it, and thins out downwards', () => {
    expect(density(GAP / 2, 0, 3)).toBe(0);
    expect(density(GAP, 0, 3)).toBeGreaterThan(0);
    expect(density(GAP, 0, 3)).toBeLessThan(density(10, 0, 3));
    expect(density(Infinity, 0, 3)).toBe(DENSITY);
    expect(density(Infinity, 2, 3)).toBeLessThan(density(Infinity, 1, 3));
    expect(density(Infinity, 0, 1)).toBe(DENSITY);
  });
});

describe('stripPixels', () => {
  it('draws no pixel on a hole or within the gap around it', () => {
    const holes = [hole(0, 0.5, 9.3, 2.6), hole(40.2, 0.4, 48, 3)];
    const pixels = stripPixels(48, 3, holes);
    expect(pixels.length).toBeGreaterThan(20);
    for (const { x, y } of pixels) expect(holeDistance(x, y, holes)).toBeGreaterThanOrEqual(GAP);
  });

  it('is always the same pattern, and a wider strip keeps the columns of a narrower one', () => {
    const narrow = stripPixels(20, 3, []);
    expect(stripPixels(20, 3, [])).toEqual(narrow);
    expect(stripPixels(60, 3, []).filter(({ x }) => x < 20)).toEqual(narrow);
    expect(narrow.every(({ x, y }) => x < 20 && y < 3)).toBe(true);
  });

  it('has more pixels in the top row than in the bottom one, and no more rows than it has', () => {
    const pixels = stripPixels(400, STRIP_MAX_ROWS + 2, []);
    const inRow = (row: number) => pixels.filter(({ y }) => y === row).length;
    expect(inRow(0)).toBeGreaterThan(inRow(STRIP_MAX_ROWS - 1));
    expect(Math.max(...pixels.map(({ y }) => y))).toBe(STRIP_MAX_ROWS - 1);
  });
});
