// The app icon: a piece of the canvas, nine pixels of the palette on a dark tile, as if
// nine people had placed one each. No letters: the logo of the university stays the only
// sign of VU. One 16×16 grid, so at 16 px every cell is one screen pixel and at 32 px two.
// make-app-icons.ts writes the files of frontend/public from it.
import pngjs from 'pngjs';

// The page and the installed app keep the bordo of the site; the tile is the dark ink
export const BORDO = '#7a003f';
export const INK = '#2b0016';

// Colours of the default palette (texts.ts names them), the yellow last as if just placed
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

// A letter of FILL, or . for the tile. Pixels of 4 × 4 cells with a cell between them and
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

export interface IconOptions {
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

// The colour of the grid at (x, y) in cells, or null on the tile
function cellColor(x: number, y: number): string | null {
  const ch = GRID[Math.floor(y)]?.[Math.floor(x)];
  return (ch && FILL[ch]) ?? null;
}

function insideTile(x: number, y: number, size: number, rounded: boolean): boolean {
  if (!rounded) return true;
  const r = (RADIUS / SIZE) * size;
  const cx = Math.min(Math.max(x, r), size - r);
  const cy = Math.min(Math.max(y, r), size - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
}

// RGBA pixels of the icon, size × size. The cells take a whole number of pixels each, so the
// pixels stay sharp at any size; only the rounded corners are smoothed (4 × 4 samples a pixel).
export function renderIcon(size: number, { rounded = true, scale = 1 }: IconOptions = {}) {
  const cell = Math.max(1, Math.floor((size * scale) / SIZE));
  const offset = Math.round((size - cell * SIZE) / 2);
  const data = Buffer.alloc(size * size * 4);
  const tile = rgb(INK);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let covered = 0;
      for (let sy = 0; sy < 4; sy++) {
        for (let sx = 0; sx < 4; sx++) {
          if (insideTile(px + (sx + 0.5) / 4, py + (sy + 0.5) / 4, size, rounded)) covered++;
        }
      }
      const gx = (px - offset) / cell;
      const gy = (py - offset) / cell;
      const color = gx >= 0 && gy >= 0 ? cellColor(gx, gy) : null;
      const [r, g, b] = color ? rgb(color) : tile;
      data.set([r, g, b, Math.round((covered / 16) * 255)], (py * size + px) * 4);
    }
  }
  return { width: size, height: size, data };
}

export function iconPng(size: number, options?: IconOptions): Buffer {
  const png = new pngjs.PNG({ width: size, height: size });
  png.data = renderIcon(size, options).data;
  return pngjs.PNG.sync.write(png);
}

// The icon as SVG: the tile and one path of the runs of cells of each colour
export function iconSvg(): string {
  const paths = Object.entries(FILL).map(([ch, color]) => {
    const d = GRID.flatMap((row, y) =>
      [...row.matchAll(new RegExp(`${ch}+`, 'g'))].map(
        (m) => `M${m.index} ${y}h${m[0].length}v1h-${m[0].length}z`
      )
    ).join('');
    return `<path fill="${color}" d="${d}"/>`;
  });
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SIZE} ${SIZE}">` +
    `<rect width="${SIZE}" height="${SIZE}" rx="${RADIUS}" fill="${INK}"/>` +
    `<g shape-rendering="crispEdges">${paths.join('')}</g></svg>\n`
  );
}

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
