import {
  fromPosition,
  type CanvasSize,
  type CanvasState,
  type PaletteColor,
} from '@mifplace/shared';

// The cells live in a source <canvas> that is not on the page, one pixel per cell; the loupe
// reads them from there too. The <canvas> on the page has the size of the viewport in screen
// pixels, and showCanvas copies the source onto it at the current zoom and offset, without
// smoothing. Scaling the source with a CSS transform and image-rendering: pixelated instead
// leaves the cells blurred in Safari.

// Draw the whole canvas received from the server
export function drawCanvas(
  canvas: HTMLCanvasElement,
  size: CanvasSize,
  state: CanvasState,
  palette: PaletteColor[]
) {
  // A snapshot of another size would shift every row, so it is not drawn at all
  if (state.pixels.length !== size.width * size.height) {
    throw new Error(
      `The canvas has ${state.pixels.length} cells, expected ${size.width}x${size.height}`
    );
  }

  // Setting the size also clears the canvas
  canvas.width = size.width;
  canvas.height = size.height;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // White background for cells nobody has painted
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size.width, size.height);

  // Color ids can have gaps, so look colors up by id, not by index in the list
  const colorById = new Map(palette.map(({ id, color }) => [id, color]));

  // The index of a cell in pixels is its position
  state.pixels.forEach((colorId, position) => {
    // Negative (unpainted) and unknown ids keep the background
    const color = colorById.get(colorId);
    if (!color) return;

    const { x, y } = fromPosition(size, position);
    paintCell(canvas, x, y, color);
  });
}

// Draw every cell from their color ids (index = position) at once, as one image: a frame of the
// timelapse (MP-49), many times a second, where a fillRect per cell would be too slow. Unpainted
// (negative) and unknown ids are white, as in drawCanvas.
export function drawCells(
  canvas: HTMLCanvasElement,
  size: CanvasSize,
  pixels: ArrayLike<number>,
  palette: PaletteColor[]
) {
  // Setting the size clears the canvas, so only when it changes
  if (canvas.width !== size.width) canvas.width = size.width;
  if (canvas.height !== size.height) canvas.height = size.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // r, g, b of every color id, white for the ids the palette does not have
  const maxId = palette.reduce((max, { id }) => Math.max(max, id), 0);
  const rgb = new Uint8Array((maxId + 1) * 3).fill(255);
  for (const { id, color } of palette) {
    rgb[id * 3] = parseInt(color.slice(1, 3), 16);
    rgb[id * 3 + 1] = parseInt(color.slice(3, 5), 16);
    rgb[id * 3 + 2] = parseInt(color.slice(5, 7), 16);
  }

  const image = ctx.createImageData(size.width, size.height);
  const data = image.data;
  const cells = Math.min(pixels.length, size.width * size.height);
  for (let i = 0; i < cells; i++) {
    const id = pixels[i];
    const known = id >= 0 && id <= maxId;
    data[i * 4] = known ? rgb[id * 3] : 255;
    data[i * 4 + 1] = known ? rgb[id * 3 + 1] : 255;
    data[i * 4 + 2] = known ? rgb[id * 3 + 2] : 255;
    data[i * 4 + 3] = 255;
  }
  // Cells the pixels do not reach (fewer than the size) stay white too
  for (let i = cells * 4; i < data.length; i++) data[i] = 255;
  ctx.putImageData(image, 0, 0);
}

// Paint one cell (x = column, y = row)
export function paintCell(canvas: HTMLCanvasElement, x: number, y: number, color: string) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.fillStyle = color;
  ctx.fillRect(x, y, 1, 1);
}

// The colour of one cell as #RRGGBB, or null where the canvas cannot be read (no context)
export function cellColor(canvas: HTMLCanvasElement, x: number, y: number): string | null {
  const ctx = canvas.getContext('2d');
  if (!ctx || typeof ctx.getImageData !== 'function') return null;
  const [r, g, b] = ctx.getImageData(x, y, 1, 1).data;
  return `#${[r, g, b].map((part) => part.toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}

// What the page shows: the viewport size and the canvas offset in CSS px, CSS px per cell,
// and screen pixels per CSS px (devicePixelRatio)
export type CanvasView = {
  width: number;
  height: number;
  x: number;
  y: number;
  cellPx: number;
  pixelRatio: number;
};

// Show the source canvas on the page canvas, each cell a block of screen pixels in one colour
export function showCanvas(
  target: HTMLCanvasElement,
  source: HTMLCanvasElement,
  size: CanvasSize,
  view: CanvasView
) {
  const width = Math.round(view.width * view.pixelRatio);
  const height = Math.round(view.height * view.pixelRatio);
  // Setting the size clears the canvas and resets the context, so only when it changes
  if (target.width !== width) target.width = width;
  if (target.height !== height) target.height = height;

  const ctx = target.getContext('2d');
  if (!ctx) return;

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.imageSmoothingEnabled = false;

  // From cells to screen pixels
  const scale = view.cellPx * view.pixelRatio;
  ctx.setTransform(scale, 0, 0, scale, view.x * view.pixelRatio, view.y * view.pixelRatio);
  // White until the first snapshot is drawn on the source
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size.width, size.height);
  if (source.width === size.width && source.height === size.height) ctx.drawImage(source, 0, 0);
}
