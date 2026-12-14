import { readFileSync } from 'node:fs';
import {
  SIDE_LAYOUT_QUERY,
  STRIP_CELL,
  STRIP_PHONE_CELL,
  STRIP_MAX_COLUMNS,
  STRIP_SIDE_CELL,
  STRIP_SIDE_MAX_COLUMNS,
  STRIP_ROWS,
  STRIP_PHONE_ROWS,
  STRIP_SIDE_ROWS,
  sideLayout,
  stripCell,
  stripColumns,
  stripRows,
} from './layout';

// The files that lay out the side layout, each with its own @media rule for it (CSS cannot
// import SIDE_LAYOUT_QUERY)
const FILES = [
  'CanvasPage.vue',
  'components/PaletteDock.vue',
  'components/HistoryDock.vue',
  'components/TopBar.vue',
];
const read = (file: string) => readFileSync(new URL(file, import.meta.url), 'utf8');

// The body of the @media rule with this query: from its "{" to the matching "}"
function mediaBody(css: string, query: string): string | null {
  const start = css.indexOf(`@media ${query} {`);
  if (start < 0) return null;
  let depth = 0;
  for (let i = css.indexOf('{', start); i < css.length; i++) {
    if (css[i] === '{') depth++;
    if (css[i] === '}' && --depth === 0) return css.slice(css.indexOf('{', start) + 1, i);
  }
  return null;
}

// The rules of a block of CSS without nesting, as selector -> property -> value, comments
// dropped: the order of the declarations does not matter, their values do
type Rules = Record<string, Record<string, string>>;
function rules(body: string): Rules {
  const out: Rules = {};
  for (const [, selector, block] of body
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const declarations = (out[selector.trim()] ??= {});
    for (const line of block.split(';')) {
      const colon = line.indexOf(':');
      if (colon > 0)
        declarations[line.slice(0, colon).trim()] = line
          .slice(colon + 1)
          .trim()
          .replace(/\s+/g, ' ');
    }
  }
  return out;
}
const side = (file: string) => rules(mediaBody(read(file), SIDE_LAYOUT_QUERY) ?? '');

describe('the side layout query', () => {
  it.each(FILES)('%s uses the query of layout.ts, and no other landscape query', (file) => {
    const css = read(file);
    expect(mediaBody(css, SIDE_LAYOUT_QUERY)).not.toBeNull();
    const landscape = css.match(/@media[^{]*orientation:\s*landscape[^{]*\{/g) ?? [];
    expect(landscape).toEqual([`@media ${SIDE_LAYOUT_QUERY} {`]);
  });

  it('puts the bar beside the canvas and the ticker under the bar, the canvas down to the bottom', () => {
    const page = side('CanvasPage.vue');
    expect(page['.page']['grid-template-areas'].match(/'[^']*'/g)).toEqual([
      "'top top'",
      "'stage dock'",
      "'stage ticker'",
    ]);
    // The canvas row takes the height that is left, and cannot be squeezed below its content
    // by the rows around it: they are as high as their content
    expect(page['.page']['grid-template-rows']).toBe('auto minmax(0, 1fr) auto');
    // The canvas column takes what the bar leaves; the bar is at least 280 px wide
    expect(page['.page']['grid-template-columns']).toMatch(/^minmax\(0, 1fr\) clamp\(280px, /);
    expect(page['.top-bar']['grid-area']).toBe('top');
    expect(page['.stage']['grid-area']).toBe('stage');
    expect(page['.dock']['grid-area']).toBe('dock');
    expect(page['.page .ticker']['grid-area']).toBe('ticker');
  });

  it('gives the message the whole width while the canvas loads', () => {
    const page = side('CanvasPage.vue');
    expect(page['.page:not(.loaded) .stage']).toMatchObject({
      'grid-column': '1 / -1',
      'grid-row': '2 / 4',
    });
    expect(read('CanvasPage.vue')).toMatch(/class="page"\s+:class="\{ loaded: ready[,\s}]/);
  });

  it('lets the side column scroll rather than cut off the button', () => {
    expect(side('CanvasPage.vue')['.dock']).toMatchObject({
      'min-height': '0',
      'overflow-y': 'auto',
    });
    // The card is placed with auto margins and does not shrink: justify-content: center (the
    // stacked bar's) or flex-end would push its top out of the column, out of scroll's reach.
    // The same for the player of the History mode, which stands there instead.
    for (const file of ['components/PaletteDock.vue', 'components/HistoryDock.vue']) {
      const dock = side(file);
      expect(dock['.card']).toMatchObject({ 'flex-shrink': '0', 'margin-block': 'auto' });
      expect(dock['.dock']).toMatchObject({
        'flex-direction': 'column',
        'justify-content': 'normal',
      });
      for (const declarations of Object.values(dock)) {
        expect(declarations['align-items'] ?? 'stretch').not.toMatch(/center|end/);
      }
    }
    // Without the ticker under it, the player has the whole column
    expect(side('CanvasPage.vue')['.page.history .dock']).toMatchObject({ 'grid-row': '2 / 4' });
  });

  it('keeps the palette in two rows of 8 in the side column, whatever the width', () => {
    const dock = side('components/PaletteDock.vue');
    expect(dock['.palette']['grid-template-columns']).toBe('repeat(8, minmax(0, 1fr))');
    // As high as on an upright phone, so the side column does not shrink what a finger taps
    expect(dock['.swatch'].height).toBe('38px');
  });

  it('keeps the label of the button on one line, a long countdown too', () => {
    const place = side('components/PaletteDock.vue')['.controls .place'];
    expect(place['white-space']).toBe('nowrap');
    expect(place.padding).toBe('0 12px');
  });
});

describe('stripCell', () => {
  it('is the smallest cell in the side layout, whatever the size', () => {
    for (const [width, height] of [
      [568, 320],
      [844, 390],
      [932, 430],
      [480, 320],
    ]) {
      expect(stripCell(width, height, true)).toBe(STRIP_SIDE_CELL);
    }
  });

  it('keeps the cells of the stacked layout as they were', () => {
    expect(stripCell(390, 844, false)).toBe(STRIP_PHONE_CELL);
    expect(stripCell(720, 1000, false)).toBe(STRIP_PHONE_CELL);
    expect(stripCell(1280, 800, false)).toBe(STRIP_PHONE_CELL);
    expect(stripCell(1280, 820, false)).toBe(STRIP_CELL);
    expect(stripCell(721, 900, false)).toBe(STRIP_CELL);
  });

  // Every size up to 2600 x 1600, both layouts: the cell is one of the three, never larger in
  // the side layout than stacked at the same size, and never larger on a lower window
  it('holds its rules for every size up to 2600 x 1600', () => {
    const cells = [STRIP_SIDE_CELL, STRIP_PHONE_CELL, STRIP_CELL];
    for (let width = 1; width <= 2600; width++) {
      let above = stripCell(width, 1, false);
      for (let height = 1; height <= 1600; height++) {
        const stacked = stripCell(width, height, false);
        const side = stripCell(width, height, true);
        if (!cells.includes(stacked) || !cells.includes(side))
          throw new Error(`${width}x${height}`);
        if (side > stacked) throw new Error(`side larger at ${width}x${height}`);
        if (stacked < above) throw new Error(`smaller on a higher window at ${width}x${height}`);
        above = stacked;
      }
    }
  });

  it('keeps the sizes of main', () => {
    expect([STRIP_CELL, STRIP_PHONE_CELL, STRIP_SIDE_CELL]).toEqual([22, 16, 8]);
  });

  it('makes the strip lower in the side layout than anywhere stacked', () => {
    expect(STRIP_SIDE_CELL).toBeLessThan(STRIP_PHONE_CELL);
    expect(STRIP_PHONE_CELL).toBeLessThan(STRIP_CELL);
  });
});

describe('stripRows', () => {
  it('has three large rows on a desktop, four smaller on a phone, five small in the side layout', () => {
    expect([STRIP_ROWS, STRIP_PHONE_ROWS, STRIP_SIDE_ROWS]).toEqual([3, 4, 5]);
    expect(stripRows(1280, 900, false)).toBe(STRIP_ROWS);
    expect(stripRows(390, 844, false)).toBe(STRIP_PHONE_ROWS);
    expect(stripRows(1280, 760, false)).toBe(STRIP_PHONE_ROWS);
    expect(stripRows(844, 390, true)).toBe(STRIP_SIDE_ROWS);
  });

  // The bar stands on the strip: about 66 px on a desktop, 64 px on a phone, 40 px held sideways
  it('makes the strip as high as the bar needs, and lowest in the side layout', () => {
    const high = (cell: number, rows: number) => cell * rows;
    expect(high(STRIP_CELL, STRIP_ROWS)).toBe(66);
    expect(high(STRIP_PHONE_CELL, STRIP_PHONE_ROWS)).toBe(64);
    expect(high(STRIP_SIDE_CELL, STRIP_SIDE_ROWS)).toBe(40);
  });
});

describe('stripColumns', () => {
  // Every width from 100 to 3200 px (no screen is narrower; under it whole cells round far
  // off): stacked, the columns of main (at most 120); in the side layout the strip, five
  // cells high, is never higher than 42 px, nor higher than stacked
  it('keeps main stacked and a low strip in the side layout, for every width up to 3200', () => {
    for (let width = 100; width <= 3200; width++) {
      for (const height of [320, 500, 819, 820, 1200]) {
        const main = Math.min(
          120,
          Math.max(1, Math.round(width / stripCell(width, height, false)))
        );
        if (stripColumns(width, height, false) !== main)
          throw new Error(`stacked ${width}x${height}`);
        const sideHigh = (STRIP_SIDE_ROWS * width) / stripColumns(width, height, true);
        const stackedHigh = (stripRows(width, height, false) * width) / main;
        if (sideHigh > 42 || sideHigh > stackedHigh + 1e-9)
          throw new Error(`side ${width}x${height}`);
      }
    }
  });

  it('caps the columns at 120 stacked and 400 in the side layout', () => {
    expect([STRIP_MAX_COLUMNS, STRIP_SIDE_MAX_COLUMNS]).toEqual([120, 400]);
    expect(stripColumns(5000, 900, false)).toBe(120);
    expect(stripColumns(5000, 400, true)).toBe(400);
    expect(stripColumns(1, 400, true)).toBe(1);
  });
});

describe('sideLayout', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('asks the browser with the query of the CSS', () => {
    const matchMedia = vi.fn((query: string) => ({ matches: query === SIDE_LAYOUT_QUERY }));
    vi.stubGlobal('window', { matchMedia });
    expect(sideLayout()).toBe(true);
    expect(matchMedia).toHaveBeenCalledWith(SIDE_LAYOUT_QUERY);
  });

  it('is off where there is no matchMedia', () => {
    vi.stubGlobal('window', {});
    expect(sideLayout()).toBe(false);
  });

  it('is off where there is no window at all', () => {
    vi.stubGlobal('window', undefined);
    expect(sideLayout()).toBe(false);
  });
});
