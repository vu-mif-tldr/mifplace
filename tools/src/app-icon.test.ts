import { describe, expect, it } from 'vitest';
import { CELLS, GRID, ico, iconPng, iconSvg, renderIcon } from './app-icon.js';
import { decodePng } from './png-canvas.js';

const pixel = (image: { width: number; data: ArrayLike<number> }, x: number, y: number) =>
  Array.from(image.data).slice((y * image.width + x) * 4, (y * image.width + x) * 4 + 4);

describe('app icon', () => {
  it('has a square grid of known cells', () => {
    const known = new RegExp(`^[.${CELLS}]+$`);
    expect(GRID.every((row) => row.length === GRID.length && known.test(row))).toBe(true);
  });

  it('draws one screen pixel a cell at 16 px: palette pixels on the dark tile', () => {
    const image = renderIcon(16);
    expect(pixel(image, 1, 1)).toEqual([0xed, 0x1c, 0x24, 255]);
    expect(pixel(image, 7, 7)).toEqual([255, 255, 255, 255]);
    expect(pixel(image, 14, 14)).toEqual([0xff, 0xc9, 0x0e, 255]);
    expect(pixel(image, 5, 7)).toEqual([0x2b, 0x00, 0x16, 255]);
  });

  it('rounds the corners of the tile unless asked not to', () => {
    expect(pixel(renderIcon(32), 0, 0)[3]).toBe(0);
    expect(pixel(renderIcon(32, { rounded: false }), 0, 0)[3]).toBe(255);
  });

  it('keeps cells whole and the grid centred at sizes not divisible by 16', () => {
    // 180 = 11 × 16 + 4: cells of 11 px, 2 px of tile on each side
    const image = renderIcon(180, { rounded: false });
    expect(pixel(image, 2 + 6 * 11, 2 + 6 * 11)).toEqual([255, 255, 255, 255]);
    expect(pixel(image, 2 + 6 * 11 - 1, 2 + 6 * 11)).toEqual([0x2b, 0x00, 0x16, 255]);
  });

  it('writes a PNG of the asked size', () => {
    const image = decodePng(iconPng(48));
    expect([image.width, image.height]).toEqual([48, 48]);
  });

  it('writes an SVG with the tile and every colour', () => {
    const svg = iconSvg();
    expect(svg).toContain('viewBox="0 0 16 16"');
    expect(svg).toContain('<rect width="16" height="16" rx="3" fill="#2b0016"/>');
    expect(svg.match(/<path /g)).toHaveLength(CELLS.length);
    expect(svg).toContain('fill="#ffc90e" d="M11 11h4v1h-4z');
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
