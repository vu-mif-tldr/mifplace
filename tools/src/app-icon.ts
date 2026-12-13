// The sign of the site: a piece of the canvas, nine pixels of the palette, as if nine people
// had placed one each. No letters: the logo of the university stays the only sign of VU.
// It stands on a transparent ground wherever it can, so one sign serves light and dark pages;
// the white pixel in the middle has a thin graphite edge around it to show on white. Only icons that
// the system wants opaque (the iOS home screen, Android's maskable icon) get the dark tile.
// make-app-icons.ts writes the files of frontend/public from it. One 16×16 grid, so at 16 px
// every cell is one screen pixel and at 32 px two.
import pngjs from 'pngjs';

// The page and the installed app keep the bordo of the site; the tile is the dark ink
export const BORDO = '#7a003f';
export const INK = '#2b0016';
// The edge of the white pixel, and its width in cells: around the pixel, in the gap to its
// neighbours, so the pixel keeps the size of the others
export const GRAPHITE = '#333333';
const EDGE = 0.375;

// Colours of the default palette (texts.ts names them), the yellow last as if just placed.
// W, the white one, gets the edge.
const FILL: Record<string, string> = {
  R: '#ed1c24',
  O: '#ff7f27',
  B: '#00a2e8',
  V: '#a349a4',
  W: '#ffffff',
  G: '#22b14c',
  I: '#3f48cc',
  P: '#ffaec9',
  Y: '#ffc90e',
};

// A letter of FILL, or . for the ground. Pixels of 4 × 4 cells with a cell between them and
// around them.
export const GRID = [
  '................',
  '.RRRR.OOOO.BBBB.',
  '.RRRR.OOOO.BBBB.',
  '.RRRR.OOOO.BBBB.',
  '.RRRR.OOOO.BBBB.',
  '................',
  '.VVVV.WWWW.GGGG.',
  '.VVVV.WWWW.GGGG.',
  '.VVVV.WWWW.GGGG.',
  '.VVVV.WWWW.GGGG.',
  '................',
  '.IIII.PPPP.YYYY.',
  '.IIII.PPPP.YYYY.',
  '.IIII.PPPP.YYYY.',
  '.IIII.PPPP.YYYY.',
  '................',
];

export const CELLS = Object.keys(FILL).join('');

const SIZE = GRID.length;
// Corner radius of the tile, in cells
const RADIUS = 3;
// The logo leaves out the empty cells around the pixels
const LOGO_FROM = 1;
const LOGO_CELLS = SIZE - 2 * LOGO_FROM;
// The white pixel: its first cell and its size, from the grid
const WHITE_AT = GRID.findIndex((row) => row.includes('W'));
const WHITE_SIZE = GRID.filter((row) => row.includes('W')).length;
const WHITE_X = GRID[WHITE_AT].indexOf('W');

export interface IconOptions {
  // true: on the dark tile, for icons the system wants opaque
  tile?: boolean;
  // false: a square tile to the edges, for icons the system rounds or masks itself
  rounded?: boolean;
  // Share of the icon the 16 cells take, 1 = all of it. Maskable icons keep the pixels in the
  // middle 80 % circle.
  scale?: number;
}

function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255];
}

// The colour at (x, y) in cells, not rounded, or null on the ground
function colorAt(x: number, y: number): string | null {
  const ch = GRID[Math.floor(y)]?.[Math.floor(x)];
  if (ch && FILL[ch]) return FILL[ch];
  // The edge: the ground just around the white pixel
  const nearWhite =
    x >= WHITE_X - EDGE &&
    x < WHITE_X + WHITE_SIZE + EDGE &&
    y >= WHITE_AT - EDGE &&
    y < WHITE_AT + WHITE_SIZE + EDGE;
  return nearWhite ? GRAPHITE : null;
}

function insideTile(x: number, y: number, size: number, rounded: boolean): boolean {
  if (!rounded) return true;
  const r = (RADIUS / SIZE) * size;
  const cx = Math.min(Math.max(x, r), size - r);
  const cy = Math.min(Math.max(y, r), size - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
}

// RGBA pixels, size × size, of `cells` cells from `from`, each a whole number of pixels so the
// pixels stay sharp; 4 × 4 samples a pixel smooth the edge of the white pixel and the corners
// of the tile.
function render(
  size: number,
  { tile = false, rounded = true, scale = 1 }: IconOptions,
  from = 0,
  cells = SIZE
) {
  const cell = Math.max(1, Math.floor((size * scale) / cells));
  const offset = Math.round((size - cell * cells) / 2);
  const data = Buffer.alloc(size * size * 4);
  const ink = rgb(INK);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const sum = [0, 0, 0, 0];
      for (let sy = 0; sy < 4; sy++) {
        for (let sx = 0; sx < 4; sx++) {
          const x = px + (sx + 0.5) / 4;
          const y = py + (sy + 0.5) / 4;
          const gx = (x - offset) / cell + from;
          const gy = (y - offset) / cell + from;
          const inside = gx >= from && gy >= from && gx < from + cells && gy < from + cells;
          const color = inside ? colorAt(gx, gy) : null;
          let sample: number[] | null = color ? rgb(color) : null;
          if (!sample && tile && insideTile(x, y, size, rounded)) sample = ink;
          if (sample) {
            sum[0] += sample[0];
            sum[1] += sample[1];
            sum[2] += sample[2];
            sum[3]++;
          }
        }
      }
      if (sum[3]) {
        const [r, g, b] = sum.slice(0, 3).map((v) => Math.round(v / sum[3]));
        data.set([r, g, b, Math.round((sum[3] / 16) * 255)], (py * size + px) * 4);
      }
    }
  }
  return { width: size, height: size, data };
}

// The icon: the whole 16 cells, transparent unless on the tile
export const renderIcon = (size: number, options: IconOptions = {}) => render(size, options);

// The logo: the pixels alone, transparent, cut to them and filling the square
export const renderLogo = (size: number) => render(size, {}, LOGO_FROM, LOGO_CELLS);

function png(image: { width: number; height: number; data: Buffer }): Buffer {
  const out = new pngjs.PNG({ width: image.width, height: image.height });
  out.data = image.data;
  return pngjs.PNG.sync.write(out);
}

export const iconPng = (size: number, options?: IconOptions) => png(renderIcon(size, options));
export const logoPng = (size: number) => png(renderLogo(size));

// One path of the runs of cells of a letter of the grid
function cellsPath(ch: string): string {
  return GRID.flatMap((row, y) =>
    [...row.matchAll(new RegExp(`${ch}+`, 'g'))].map(
      (m) => `M${m.index} ${y}h${m[0].length}v1h-${m[0].length}z`
    )
  ).join('');
}

// The pixels as SVG shapes: the graphite edge, a square a little larger than the white pixel
// under it, then one path of each colour
function pixelsSvg(): string {
  const colours = Object.entries(FILL)
    .map(([ch, color]) => `<path fill="${color}" d="${cellsPath(ch)}"/>`)
    .join('');
  const outer = WHITE_SIZE + 2 * EDGE;
  return (
    `<rect x="${WHITE_X - EDGE}" y="${WHITE_AT - EDGE}" width="${outer}" height="${outer}" fill="${GRAPHITE}"/>` +
    `<g shape-rendering="crispEdges">${colours}</g>`
  );
}

// Both SVGs state their size as well as the viewBox: an SVG with only a viewBox has no size of
// its own, and Safari showed a letter in the tab instead of the favicon.

// The favicon: the whole 16 cells, so a cell stays one screen pixel at 16 px, transparent
export const iconSvg = () =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 ${SIZE} ${SIZE}">${pixelsSvg()}</svg>\n`;

// The logo: cut to the pixels, transparent, as large as logo.png
export const logoSvg = () =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="448" height="448" viewBox="${LOGO_FROM} ${LOGO_FROM} ${LOGO_CELLS} ${LOGO_CELLS}">${pixelsSvg()}</svg>\n`;

// An .ico of PNG images (every browser since IE 9 reads them), smallest first
export function ico(images: { size: number; png: Buffer }[]): Buffer {
  const header = Buffer.alloc(6 + 16 * images.length);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach(({ size, png }, i) => {
    const entry = 6 + 16 * i;
    header.writeUInt8(size % 256, entry);
    header.writeUInt8(size % 256, entry + 1);
    header.writeUInt16LE(1, entry + 4);
    header.writeUInt16LE(32, entry + 6);
    header.writeUInt32LE(png.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += png.length;
  });
  return Buffer.concat([header, ...images.map(({ png }) => png)]);
}
