import { describe, expect, it } from 'vitest';
import { GRID, ico, iconPng, iconSvg, renderIcon } from './app-icon.js';
import { decodePng } from './png-canvas.js';

const pixel = (image: { width: number; data: ArrayLike<number> }, x: number, y: number) =>
  Array.from(image.data).slice((y * image.width + x) * 4, (y * image.width + x) * 4 + 4);

describe('app icon', () => {
  it('has a square grid of known cells', () => {
    expect(GRID.every((row) => row.length === GRID.length && /^[.XA]+$/.test(row))).toBe(true);
  });

  it('draws one screen pixel a cell at 16 px: white letters, yellow tip, bordo tile', () => {
    const image = renderIcon(16);
    expect(pixel(image, 1, 2)).toEqual([255, 255, 255, 255]);
    expect(pixel(image, 3, 12)).toEqual([0xff, 0xd6, 0x35, 255]);
    expect(pixel(image, 8, 8)).toEqual([0x7a, 0x00, 0x3f, 255]);
  });

  it('rounds the corners of the tile unless asked not to', () => {
    expect(pixel(renderIcon(32), 0, 0)[3]).toBe(0);
    expect(pixel(renderIcon(32, { rounded: false }), 0, 0)[3]).toBe(255);
  });

  it('keeps cells whole and the grid centred at sizes not divisible by 16', () => {
    // 180 = 11 × 16 + 4: cells of 11 px, 2 px of tile on each side
    const image = renderIcon(180, { rounded: false });
    expect(pixel(image, 2 + 11, 2 + 2 * 11)).toEqual([255, 255, 255, 255]);
    expect(pixel(image, 2 + 11 - 1, 2 + 2 * 11)).toEqual([0x7a, 0x00, 0x3f, 255]);
  });

  it('writes a PNG of the asked size', () => {
    const image = decodePng(iconPng(48));
    expect([image.width, image.height]).toEqual([48, 48]);
  });

  it('writes an SVG with the tile and both colours', () => {
    const svg = iconSvg();
    expect(svg).toContain('viewBox="0 0 16 16"');
    expect(svg).toContain('fill="#ffffff"');
    expect(svg).toContain('fill="#ffd635" d="M3 12h2v1h-2z');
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
