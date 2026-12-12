// The canvas page has two layouts. Stacked: the strip, the top bar, the canvas, the bar with
// the palette and the ticker, one under the other. Side: on a screen wider than high and at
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
// CSS cannot import this string, so CanvasPage.vue, PaletteDock.vue and TopBar.vue write it
// out in their @media rules; layout.test.ts keeps them equal.
export const SIDE_LAYOUT_QUERY = '(orientation: landscape) and (max-height: 500px)';

// The cell of the pixel strip at the top, px: as many columns as fit at about this size each,
// and the strip is three cells high. Smaller on a phone or a short window, so the canvas keeps
// its room, and smallest in the side layout, where every pixel of height is the canvas's.
export const STRIP_CELL = 22;
export const STRIP_PHONE_CELL = 16;
export const STRIP_SIDE_CELL = 8;

export function stripCell(width: number, height: number, side: boolean): number {
  if (side) return STRIP_SIDE_CELL;
  return width <= 720 || height < 820 ? STRIP_PHONE_CELL : STRIP_CELL;
}

// How many columns the strip has at this width: as many as fit at about one cell each, at
// least one. At most 120 stacked, as on main; up to 400 in the side layout, so the strip of
// a wide but low window stays three small cells high (24 px) and is never higher than stacked.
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
