import type { CanvasSize } from '@mifplace/shared';

// Screen px per cell at zoom 1, so that the whole canvas fits the viewport.
// The longer side of the canvas touches the viewport edges.
export function fitCellSize(size: CanvasSize, viewportWidth: number, viewportHeight: number) {
  return Math.min(viewportWidth / size.width, viewportHeight / size.height);
}

// Offset of the canvas inside the viewport along one axis, in screen px.
// A canvas longer than the viewport can move only until its far edge reaches the viewport
// edge, so no empty space is shown. A shorter one is centered and does not move.
export function clampOffset(offset: number, canvasLength: number, viewportLength: number) {
  if (canvasLength <= viewportLength) return (viewportLength - canvasLength) / 2;
  return Math.min(0, Math.max(viewportLength - canvasLength, offset));
}

// Offset along one axis after zooming from `scale` to `newScale` around `point` (both in
// viewport px), so the spot under the point stays under it
export function zoomOffset(offset: number, point: number, scale: number, newScale: number) {
  return point - (point - offset) * (newScale / scale);
}

export type Cell = { x: number; y: number };

// Centre of a cell in viewport px: the canvas starts at `offset` and has `cellPx` px per cell
export function cellCenter(cell: Cell, offset: Cell, cellPx: number): Cell {
  return { x: offset.x + (cell.x + 0.5) * cellPx, y: offset.y + (cell.y + 0.5) * cellPx };
}

// The cell at a point in viewport px, or null when the point is beside the canvas. The canvas
// starts at `offset` and has `cellPx` px per cell.
export function cellAt(point: Cell, offset: Cell, cellPx: number, size: CanvasSize): Cell | null {
  const x = Math.floor((point.x - offset.x) / cellPx);
  const y = Math.floor((point.y - offset.y) / cellPx);
  if (x < 0 || y < 0 || x >= size.width || y >= size.height) return null;
  return { x, y };
}

// The cell nearest to a point in viewport px: the one under it, or beside the canvas the
// closest one on its edge
export function nearestCell(point: Cell, offset: Cell, cellPx: number, size: CanvasSize): Cell {
  return clampCell(
    {
      x: Math.floor((point.x - offset.x) / cellPx),
      y: Math.floor((point.y - offset.y) / cellPx),
    },
    size
  );
}

// The cell kept on the canvas: a step past an edge stops at it
export function clampCell(cell: Cell, size: CanvasSize): Cell {
  return {
    x: Math.min(size.width - 1, Math.max(0, cell.x)),
    y: Math.min(size.height - 1, Math.max(0, cell.y)),
  };
}

// Offset along one axis that brings cell `index` into the view with up to two cells of room
// around it; the same offset while it is in view already. For the keyboard (MP-159): the
// picked cell does not walk out of a zoomed-in view.
export function offsetToShow(offset: number, index: number, cellPx: number, viewLength: number) {
  const room = Math.max(0, Math.min(cellPx * 2, (viewLength - cellPx) / 2));
  const start = offset + index * cellPx;
  const end = start + cellPx;
  if (start < room) return offset + room - start;
  if (end > viewLength - room) return offset - (end - (viewLength - room));
  return offset;
}

// A click on the cell that is already selected places the pixel (FR-7: pick, then confirm);
// a click anywhere else only moves the selection
export function clickAction(selected: Cell | null, clicked: Cell): 'place' | 'select' {
  return selected && selected.x === clicked.x && selected.y === clicked.y ? 'place' : 'select';
}

export type Rect = { x: number; y: number; width: number; height: number };

// The part of `rect` inside a `width` x `height` viewport; zero size when it is all outside
export function visiblePart(rect: Rect, width: number, height: number): Rect {
  const x = Math.max(0, rect.x);
  const y = Math.max(0, rect.y);
  return {
    x,
    y,
    width: Math.max(0, Math.min(width, rect.x + rect.width) - x),
    height: Math.max(0, Math.min(height, rect.y + rect.height) - y),
  };
}

// Width of the mark on the selected cell (its ticks, the loupe gap): around the cell, never
// smaller than a fingertip mark
export function ringSize(cellPx: number) {
  return Math.max(34, cellPx + 18);
}

// Width of a coordinate label (CoordsLabel.vue), px: 11 px of padding on each side and
// about 8 px per character of its monospace 13 px text ("127, 127" is 86 px)
export function labelWidth(text: string): number {
  return 22 + 8 * text.length;
}

// Whether the coordinates of a cell go left of its mark instead of right: right while they
// fit there, else the side with more room (which is the left wherever they fit there), so the
// right edge of the view does not cut them off. `x` is the centre of the cell, `reach` how far
// from it the label starts, `width` the label's width.
export function labelOnLeft(x: number, reach: number, width: number, viewWidth: number): boolean {
  return x + reach + width > viewWidth && x > viewWidth / 2;
}

// Height of a coordinate label, px: 13 px text on a 16 px line and 5 px of padding above and below
export const LABEL_HEIGHT = 26;

// Beside the mark the label runs from 14 px above the centre of the cell to 12 px below it
// (SelectionRing.vue: `.label { top: -14px }`)
export const LABEL_RISE = 14;

// Where the coordinates of the selected cell go around its mark: right while they fit there,
// else left, else (a view too narrow for either, 480x320 held sideways) above the mark, or
// below it at the top of the view. At the top or bottom edge of the view (zoomed in), where a
// label beside the mark would be cut, below or above it. `reach` is how far from the centre
// of the cell they start.
export type LabelSide = 'right' | 'left' | 'above' | 'below';

export function labelSide(
  x: number,
  y: number,
  reach: number,
  width: number,
  viewWidth: number,
  viewHeight: number
): LabelSide {
  if (y - LABEL_RISE < 0) return 'below';
  if (y - LABEL_RISE + LABEL_HEIGHT > viewHeight) return 'above';
  if (x + reach + width <= viewWidth) return 'right';
  if (x - reach - width >= 0) return 'left';
  return y - reach - LABEL_HEIGHT >= 0 ? 'above' : 'below';
}

// Above or below the mark: the left edge of the label from the centre of the cell, so the
// label is centred on the cell but stays inside the view
export function labelShift(x: number, width: number, viewWidth: number): number {
  return Math.min(Math.max(-width / 2, -x), viewWidth - x - width);
}
