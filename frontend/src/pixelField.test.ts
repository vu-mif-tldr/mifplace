import {
  FIELD_PALETTE,
  FIELD_TIMING,
  createField,
  pixelAlpha,
  placePixel,
  resizeField,
  seedField,
} from './pixelField';

// A repeatable stand-in for Math.random
function seeded(seed = 1): () => number {
  let state = seed;
  return () => {
    state = (state * 16807) % 2147483647;
    return (state - 1) / 2147483646;
  };
}

describe('pixelField', () => {
  it('places pixels inside the grid, in colours of the palette', () => {
    const field = createField();
    resizeField(field, 10, 6);
    const random = seeded();
    for (let i = 0; i < 500; i++) placePixel(field, i, random);
    expect(field.pixels.size).toBeGreaterThan(0);
    for (const p of field.pixels.values()) {
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.x).toBeLessThan(10);
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.y).toBeLessThan(6);
      expect(FIELD_PALETTE).toContain(p.color);
    }
  });

  it('places nothing on an empty grid', () => {
    const field = createField();
    placePixel(field, 0, seeded());
    expect(field.pixels.size).toBe(0);
  });

  it('starts with pixels already on the field', () => {
    const field = createField();
    resizeField(field, 40, 30);
    seedField(field, 100_000, seeded());
    expect(field.pixels.size).toBeGreaterThan(20);
  });

  it('drops pixels that no longer fit when the grid shrinks', () => {
    const field = createField();
    resizeField(field, 20, 20);
    seedField(field, 100_000, seeded());
    resizeField(field, 5, 5);
    for (const p of [...field.pixels.values(), ...field.recent]) {
      expect(p.x).toBeLessThan(5);
      expect(p.y).toBeLessThan(5);
    }
  });

  it('pops a pixel in, keeps it, then fades it out', () => {
    const { pop, life, fade } = FIELD_TIMING;
    const p = { x: 0, y: 0, color: '#FFFFFF', born: 1000 };
    expect(pixelAlpha(p, 1000)).toBe(0);
    expect(pixelAlpha(p, 1000 + pop / 2)).toBeCloseTo(0.5);
    expect(pixelAlpha(p, 1000 + pop)).toBe(1);
    expect(pixelAlpha(p, 1000 + life - fade / 2)).toBeCloseTo(0.5);
    expect(pixelAlpha(p, 1000 + life)).toBe(0);
    // Reduced motion: always shown
    expect(pixelAlpha(p, 1000 + life * 3, true)).toBe(1);
  });
});
