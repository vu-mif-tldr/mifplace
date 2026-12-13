// The canvas page has two layouts. Stacked: the top bar (on the strip of pixels), the canvas,
// the bar with the palette and the ticker, one under the other. Side: on a screen wider than high and at
// most 500 px high (a phone held sideways), the bar with the palette stands right of the
// canvas, so the canvas keeps its height (MP-155). Stacked there, the bar and the top bar took
// all the height and the canvas got 0 px. Every phone held sideways is lower than 500 px; a
// tablet is higher and keeps the stacked layout as it was, and so does a desktop window unless
// it is made lower than 500 px, where the side layout serves it better too.
//
// The side column is clamp(280px, 60vw, 400px), so the smallest phone, 480x320, gets a
// 219 px canvas box with a 176 px drawn canvas. A narrower column would give it about 208 px,
// but the 8 swatches of a row would be under 24 px wide, smaller than a finger should tap.
//
// Limits of the side layout:
// - The canvas is 200 px or more from about 540 px of width and 304 px of height. Narrower
//   (a phone in split screen, 360x340: 64 px) or lower (568x270: 169 px) it is smaller, and
//   under about 300 px of height the side column scrolls to reach the button.
// - There is no loupe over a phone's canvas (loupeHasRoom in loupe.ts): a tap picks the cell
//   under the finger, and a correction by one cell needs a pinch to zoom in.
// - A window 501 to 640 px high and narrower than 961 px is not covered: it keeps the
//   stacked layout and its small canvas, as before (844x501: 59 px).
//
// CSS cannot import this string, so CanvasPage.vue, PaletteDock.vue and TopBar.vue write it
// out in their @media rules; layout.test.ts keeps them equal.
export const SIDE_LAYOUT_QUERY = '(orientation: landscape) and (max-height: 500px)';

// The cell of the pixel strip at the top, px: as many columns as fit at about this size each,
// and the strip is stripRows cells high. The top bar stands on it, so it is as high as the bar:
// smaller on a phone or a short window, so the canvas keeps its room, and smallest in the side
// layout, where every pixel of height is the canvas's.
export const STRIP_CELL = 22;
export const STRIP_PHONE_CELL = 16;
export const STRIP_SIDE_CELL = 8;

export function stripCell(width: number, height: number, side: boolean): number {
  if (side) return STRIP_SIDE_CELL;
  return width <= 720 || height < 820 ? STRIP_PHONE_CELL : STRIP_CELL;
}

// How many rows the strip has: three of the large cells on a desktop (66 px), four of the
// smaller ones on a phone or a short window (64 px) and five of the smallest in the side
// layout (40 px). The bar stands at the bottom of the strip, so on a phone, where the name and
// the count take nearly the whole width, the top row stays free for the pixels.
export const STRIP_ROWS = 3;
export const STRIP_PHONE_ROWS = 4;
export const STRIP_SIDE_ROWS = 5;

export function stripRows(width: number, height: number, side: boolean): number {
  const cell = stripCell(width, height, side);
  if (cell === STRIP_SIDE_CELL) return STRIP_SIDE_ROWS;
  return cell === STRIP_PHONE_CELL ? STRIP_PHONE_ROWS : STRIP_ROWS;
}

// How many columns the strip has at this width: as many as fit at about one cell each, at
// least one. At most 120 stacked, as on main; up to 400 in the side layout, so the strip of
// a wide but low window stays five small cells high (40 px) and lower than stacked.
export const STRIP_MAX_COLUMNS = 120;
export const STRIP_SIDE_MAX_COLUMNS = 400;

export function stripColumns(width: number, height: number, side: boolean): number {
  const most = side ? STRIP_SIDE_MAX_COLUMNS : STRIP_MAX_COLUMNS;
  return Math.min(most, Math.max(1, Math.round(width / stripCell(width, height, side))));
}

// Is the side layout on now? False where there is no matchMedia (tests without a DOM).
export function sideLayout(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(SIDE_LAYOUT_QUERY).matches
    : false;
}
