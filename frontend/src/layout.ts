// The canvas page has two layouts. Stacked: the strip, the top bar, the canvas, the bar with
// the palette and the ticker, one under the other. Side: on a screen wider than high and at
// most 500 px high (a phone held sideways), the bar with the palette stands right of the
// canvas, so the canvas keeps its height (MP-155). Stacked there, the bar and the top bar took
// all the height and the canvas got 0 px. Every phone held sideways is lower than 500 px; a
// tablet or a desktop window is higher and keeps the stacked layout as it was.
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

// Is the side layout on now? False where there is no matchMedia (tests without a DOM).
export function sideLayout(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(SIDE_LAYOUT_QUERY).matches
    : false;
}
