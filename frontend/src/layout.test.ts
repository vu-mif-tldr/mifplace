import { readFileSync } from 'node:fs';
import {
  SIDE_LAYOUT_QUERY,
  STRIP_CELL,
  STRIP_PHONE_CELL,
  STRIP_SIDE_CELL,
  sideLayout,
  stripCell,
} from './layout';

// The files that lay out the side layout, each with its own @media rule for it (CSS cannot
// import SIDE_LAYOUT_QUERY)
const FILES = ['CanvasPage.vue', 'components/PaletteDock.vue', 'components/TopBar.vue'];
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

describe('the side layout query', () => {
  it.each(FILES)('%s uses the query of layout.ts, and no other landscape query', (file) => {
    const css = read(file);
    expect(mediaBody(css, SIDE_LAYOUT_QUERY)).not.toBeNull();
    const landscape = css.match(/@media[^{]*orientation:\s*landscape[^{]*\{/g) ?? [];
    expect(landscape).toEqual([`@media ${SIDE_LAYOUT_QUERY} {`]);
  });

  it('puts the bar beside the canvas, down to the bottom, and the ticker under the canvas', () => {
    const body = mediaBody(read('CanvasPage.vue'), SIDE_LAYOUT_QUERY)!;
    const areas = body.match(/grid-template-areas:([^;]*);/)![1].match(/'[^']*'/g);
    expect(areas).toEqual(["'strip strip'", "'top top'", "'stage dock'", "'ticker dock'"]);
    // The canvas row takes the height that is left, and cannot be squeezed below its content
    // by the rows around it: they are as high as their content
    expect(body).toMatch(/grid-template-rows:\s*auto auto minmax\(0, 1fr\) auto;/);
    for (const part of ['pixel-strip', 'top-bar', 'stage', 'dock', 'ticker']) {
      expect(body).toMatch(new RegExp(`\\.${part} \\{[^}]*grid-area:`));
    }
  });

  it('lets the side column scroll rather than cut off the button', () => {
    const body = mediaBody(read('CanvasPage.vue'), SIDE_LAYOUT_QUERY)!;
    expect(body).toMatch(/\.dock \{[^}]*min-height: 0;[^}]*overflow-y: auto;/);
    // The card is placed with auto margins and does not shrink: justify-content or flex-end
    // would push its top out of the column, where scrolling cannot reach it
    const dock = mediaBody(read('components/PaletteDock.vue'), SIDE_LAYOUT_QUERY)!;
    expect(dock).toMatch(/\.card \{[^}]*flex-shrink: 0;[^}]*margin-block: auto;/);
    expect(dock).toMatch(/\.dock \{[^}]*justify-content: normal;/);
    expect(dock).not.toMatch(
      /justify-content: (center|flex-end|end)|align-items: (center|flex-end)/
    );
  });

  it('keeps the palette in two rows of 8 in the side column, whatever the width', () => {
    const dock = mediaBody(read('components/PaletteDock.vue'), SIDE_LAYOUT_QUERY)!;
    expect(dock).toMatch(/grid-template-columns: repeat\(8, minmax\(0, 1fr\)\);/);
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

  it('keeps the sizes of main stacked, and a 24 px strip in the side layout', () => {
    expect([STRIP_CELL, STRIP_PHONE_CELL, STRIP_SIDE_CELL]).toEqual([22, 16, 8]);
  });

  it('makes the strip lower in the side layout than anywhere stacked', () => {
    expect(STRIP_SIDE_CELL).toBeLessThan(STRIP_PHONE_CELL);
    expect(STRIP_PHONE_CELL).toBeLessThan(STRIP_CELL);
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
