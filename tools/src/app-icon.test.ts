import { describe, expect, it } from 'vitest';
import {
  CELLS,
  GRID,
  ico,
  iconPng,
  iconSvg,
  logoPng,
  logoSvg,
  renderIcon,
  renderLogo,
} from './app-icon.js';
import { decodePng } from './png-canvas.js';

const pixel = (image: { width: number; data: ArrayLike<number> }, x: number, y: number) =>
  Array.from(image.data).slice((y * image.width + x) * 4, (y * image.width + x) * 4 + 4);

describe('app icon', () => {
  it('has a square grid of known cells', () => {
    const known = new RegExp(`^[.${CELLS}]+$`);
    expect(GRID.every((row) => row.length === GRID.length && known.test(row))).toBe(true);
  });

  it('draws one screen pixel a cell at 32 px: palette pixels on a transparent ground', () => {
    const image = renderIcon(32);
    expect(pixel(image, 2, 2)).toEqual([0xed, 0x1c, 0x24, 255]);
    expect(pixel(image, 29, 29)).toEqual([0xff, 0xc9, 0x0e, 255]);
    expect(pixel(image, 10, 14)[3]).toBe(0);
    expect(pixel(image, 0, 0)[3]).toBe(0);
  });

  it('gives the white pixel a graphite edge around it, the pixel as large as the others', () => {
    // 64 px: cells of 4 px, the white pixel from 24 to 40 like its neighbours, its edge 1.5 px
    const image = renderIcon(64);
    expect(pixel(image, 24, 32)).toEqual([255, 255, 255, 255]);
    expect(pixel(image, 39, 32)).toEqual([255, 255, 255, 255]);
    expect(pixel(image, 23, 32)).toEqual([0x33, 0x33, 0x33, 255]);
    expect(pixel(image, 40, 32)).toEqual([0x33, 0x33, 0x33, 255]);
    expect(pixel(image, 21, 32)[3]).toBe(0);
    // The edge does not reach the purple pixel to the left
    expect(pixel(image, 19, 32)).toEqual([0xa3, 0x49, 0xa4, 255]);
  });

  it('puts the pixels on the dark tile when asked, its corners rounded unless asked not to', () => {
    expect(pixel(renderIcon(32, { tile: true }), 10, 14)).toEqual([0x2b, 0x00, 0x16, 255]);
    expect(pixel(renderIcon(32, { tile: true }), 0, 0)[3]).toBe(0);
    expect(pixel(renderIcon(32, { tile: true, rounded: false }), 0, 0)[3]).toBe(255);
  });

  it('keeps cells whole and the grid centred at sizes not divisible by 16', () => {
    // 180 = 11 × 16 + 4: cells of 11 px, 2 px of tile on each side
    const image = renderIcon(180, { tile: true, rounded: false });
    expect(pixel(image, 2 + 11, 2 + 11)).toEqual([0xed, 0x1c, 0x24, 255]);
    expect(pixel(image, 2 + 11 - 1, 2 + 11)).toEqual([0x2b, 0x00, 0x16, 255]);
  });

  it('cuts the logo to the pixels', () => {
    // 14 cells of 2 px: the red pixel starts at the corner, the gaps are transparent
    const logo = renderLogo(28);
    expect(pixel(logo, 0, 0)).toEqual([0xed, 0x1c, 0x24, 255]);
    expect(pixel(logo, 8, 0)[3]).toBe(0);
    expect(pixel(logo, 27, 27)).toEqual([0xff, 0xc9, 0x0e, 255]);
    expect(decodePng(logoPng(448)).width).toBe(448);
  });

  it('writes a PNG of the asked size', () => {
    const image = decodePng(iconPng(48));
    expect([image.width, image.height]).toEqual([48, 48]);
  });

  it('writes the favicon and the logo as transparent SVG', () => {
    const favicon = iconSvg();
    expect(favicon).toContain('width="32" height="32" viewBox="0 0 16 16"');
    expect(favicon).toContain('fill="#ffc90e" d="M11 11h4v1h-4z');
    expect(favicon).toContain(
      '<rect x="5.625" y="5.625" width="4.75" height="4.75" fill="#333333"/>'
    );
    expect(favicon).toContain('fill="#ffffff" d="M6 6h4v1h-4z');
    expect(favicon).not.toContain('#2b0016');
    expect(logoSvg()).toContain('width="448" height="448" viewBox="1 1 14 14"');
  });

  it('packs PNGs into an .ico with a directory entry for each', () => {
    const images = [16, 32].map((size) => ({ size, png: iconPng(size) }));
    const file = ico(images);
    expect(file.readUInt16LE(2)).toBe(1);
    expect(file.readUInt16LE(4)).toBe(2);
    expect(file.readUInt8(6 + 16)).toBe(32);
    const offset = file.readUInt32LE(6 + 16 + 12);
    expect(file.subarray(offset)).toEqual(images[1].png);
  });
});
