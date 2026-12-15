import { readFileSync } from 'node:fs';
import {
  cellAt,
  cellCenter,
  clampOffset,
  clickAction,
  clampCell,
  nearestCell,
  offsetToShow,
  fitCellSize,
  labelOnLeft,
  labelShift,
  labelSide,
  labelWidth,
  LABEL_HEIGHT,
  LABEL_RISE,
  ringSize,
  visiblePart,
  zoomOffset,
} from './view';

describe('fitCellSize', () => {
  it('keeps 5 px per cell for the default 128x128 canvas in 640 px', () => {
    expect(fitCellSize({ width: 128, height: 128 }, 640, 640)).toBe(5);
  });

  it('fits the longer side of a non-square canvas', () => {
    expect(fitCellSize({ width: 200, height: 100 }, 640, 640)).toBe(3.2);
    expect(fitCellSize({ width: 100, height: 200 }, 640, 640)).toBe(3.2);
    expect(fitCellSize({ width: 1000, height: 500 }, 640, 640)).toBe(0.64);
  });

  it('scales a small canvas up', () => {
    expect(fitCellSize({ width: 32, height: 32 }, 640, 640)).toBe(20);
  });
});

describe('clampOffset', () => {
  it('centers a canvas shorter than the viewport, whatever the offset', () => {
    expect(clampOffset(0, 320, 640)).toBe(160);
    expect(clampOffset(-500, 320, 640)).toBe(160);
    expect(clampOffset(500, 320, 640)).toBe(160);
  });

  it('keeps a canvas of the viewport size in place', () => {
    expect(clampOffset(-10, 640, 640)).toBe(0);
  });

  it('lets a longer canvas move only until its edge reaches the viewport edge', () => {
    expect(clampOffset(-100, 1280, 640)).toBe(-100);
    expect(clampOffset(50, 1280, 640)).toBe(0);
    expect(clampOffset(-1000, 1280, 640)).toBe(-640);
  });
});

describe('zoomOffset', () => {
  it('keeps the spot under the point in place', () => {
    // The canvas starts at 100; the point at 300 is 200 px into it. Twice the zoom: 400 px.
    expect(zoomOffset(100, 300, 1, 2)).toBe(-100);
    expect(zoomOffset(-100, 300, 2, 1)).toBe(100);
  });

  it('does not move the canvas when the zoom stays the same', () => {
    expect(zoomOffset(42, 300, 3, 3)).toBe(42);
  });
});

describe('cellCenter', () => {
  it('is the middle of the cell on screen', () => {
    expect(cellCenter({ x: 0, y: 0 }, { x: 10, y: 20 }, 5)).toEqual({ x: 12.5, y: 22.5 });
    expect(cellCenter({ x: 3, y: 1 }, { x: -100, y: 0 }, 10)).toEqual({ x: -65, y: 15 });
  });
});

describe('cellAt', () => {
  const size = { width: 128, height: 128 };
  const origin = { x: 0, y: 0 };

  it('turns a point into a cell (5x5 px each on a 640 px canvas)', () => {
    expect(cellAt({ x: 12, y: 7 }, origin, 5, size)).toEqual({ x: 2, y: 1 });
  });

  it('keeps points on a cell edge in that cell', () => {
    expect(cellAt({ x: 0, y: 4.9 }, origin, 5, size)).toEqual({ x: 0, y: 0 });
    expect(cellAt({ x: 5, y: 5 }, origin, 5, size)).toEqual({ x: 1, y: 1 });
  });

  it('takes the canvas offset and zoom into account', () => {
    // Zoomed in 4 times (20 px per cell) and moved, the canvas starts at 100, 50
    expect(cellAt({ x: 100 + 20 * 7 + 19, y: 50 + 20 * 3 }, { x: 100, y: 50 }, 20, size)).toEqual({
      x: 7,
      y: 3,
    });
  });

  it('works for a non-square canvas', () => {
    // 200x100 cells shown as 640x320 px, 3.2 px per cell
    const wide = { width: 200, height: 100 };
    expect(cellAt({ x: 639, y: 319 }, origin, 3.2, wide)).toEqual({ x: 199, y: 99 });
    expect(cellAt({ x: 3.3, y: 3.1 }, origin, 3.2, wide)).toEqual({ x: 1, y: 0 });
  });

  it('finds no cell beside the canvas', () => {
    expect(cellAt({ x: 99, y: 60 }, { x: 100, y: 50 }, 5, size)).toBeNull();
    expect(cellAt({ x: 120, y: 49 }, { x: 100, y: 50 }, 5, size)).toBeNull();
    expect(cellAt({ x: 740, y: 60 }, { x: 100, y: 50 }, 5, size)).toBeNull();
    expect(cellAt({ x: 120, y: 690 }, { x: 100, y: 50 }, 5, size)).toBeNull();
  });
});

describe('nearestCell', () => {
  const size = { width: 10, height: 5 };

  it('is the cell under a point on the canvas', () => {
    expect(nearestCell({ x: 25, y: 14 }, { x: 0, y: 0 }, 10, size)).toEqual({ x: 2, y: 1 });
  });

  it('is the closest cell on the edge for a point beside the canvas', () => {
    expect(nearestCell({ x: -30, y: 500 }, { x: 0, y: 0 }, 10, size)).toEqual({ x: 0, y: 4 });
  });
});

describe('clampCell', () => {
  it('stops a cell past an edge at the edge', () => {
    const size = { width: 10, height: 5 };
    expect(clampCell({ x: -3, y: 9 }, size)).toEqual({ x: 0, y: 4 });
    expect(clampCell({ x: 4, y: 2 }, size)).toEqual({ x: 4, y: 2 });
  });
});

describe('offsetToShow', () => {
  // 100 px per cell in a 640 px view: two cells (200 px) of room are kept on each side
  it('keeps the offset while the cell has its room', () => {
    expect(offsetToShow(0, 2, 100, 640)).toBe(0);
    expect(offsetToShow(0, 3, 100, 640)).toBe(0);
  });

  it('moves the canvas so a cell past either side gets its room', () => {
    expect(offsetToShow(0, 4, 100, 640)).toBe(-60);
    expect(offsetToShow(-500, 4, 100, 640)).toBe(-200);
  });

  it('keeps less room when the view is too small for two cells on each side', () => {
    // (300 - 100) / 2 = 100 px of room
    expect(offsetToShow(0, 2, 100, 300)).toBe(-100);
  });
});

describe('clickAction', () => {
  it('selects a cell when nothing is selected', () => {
    expect(clickAction(null, { x: 1, y: 2 })).toBe('select');
  });

  it('places on a second click on the same cell', () => {
    expect(clickAction({ x: 1, y: 2 }, { x: 1, y: 2 })).toBe('place');
  });

  it('moves the selection on a click on another cell', () => {
    expect(clickAction({ x: 1, y: 2 }, { x: 2, y: 2 })).toBe('select');
    expect(clickAction({ x: 1, y: 2 }, { x: 1, y: 3 })).toBe('select');
  });
});

describe('visiblePart', () => {
  it('keeps a rectangle that is fully inside', () => {
    expect(visiblePart({ x: 10, y: 10, width: 50, height: 40 }, 100, 100)).toEqual({
      x: 10,
      y: 10,
      width: 50,
      height: 40,
    });
  });

  it('cuts a rectangle larger than the viewport to the viewport', () => {
    expect(visiblePart({ x: -50, y: -20, width: 300, height: 300 }, 100, 80)).toEqual({
      x: 0,
      y: 0,
      width: 100,
      height: 80,
    });
  });

  it('has zero size when the rectangle is outside', () => {
    const part = visiblePart({ x: 200, y: 0, width: 50, height: 50 }, 100, 100);
    expect(part.width).toBe(0);
  });
});

describe('labelOnLeft', () => {
  it('keeps the coordinates right of the mark while they fit there', () => {
    // 568x320 held sideways: a 211 px view, the label starts 25 px from the cell
    expect(labelWidth('50, 57')).toBe(70);
    expect(labelWidth('127, 127')).toBe(86);
    expect(labelOnLeft(100, 25, 70, 211)).toBe(false);
    expect(labelOnLeft(211 - 25 - 70, 25, 70, 211)).toBe(false);
    expect(labelOnLeft(600, 25, 86, 1400)).toBe(false);
  });

  it('moves them left where they would leave the view and fit on the left', () => {
    expect(labelOnLeft(211 - 25 - 70 + 1, 25, 70, 211)).toBe(true);
    expect(labelOnLeft(200, 25, 86, 211)).toBe(true);
  });

  it('takes the side with more room where they fit on neither', () => {
    // 2 x (25 + 86) = 222 px is more than the view
    expect(labelOnLeft(104, 25, 86, 211)).toBe(false);
    expect(labelOnLeft(105.5, 25, 86, 211)).toBe(false);
    expect(labelOnLeft(106, 25, 86, 211)).toBe(true);
  });
});

describe('labelSide', () => {
  it('goes right, else left, else above or below in a view too narrow for both', () => {
    expect(labelSide(100, 100, 25, 70, 211, 211)).toBe('right');
    expect(labelSide(211 - 25 - 70, 100, 25, 70, 211, 211)).toBe('right');
    expect(labelSide(211 - 25 - 70 + 0.5, 100, 25, 70, 211, 211)).toBe('left');
    expect(labelSide(150, 100, 25, 70, 211, 211)).toBe('left');
    // Room for the label on the left only from 95 px: x 95 fits there, 94.5 does not
    expect(labelSide(95, 100, 25, 70, 180, 180)).toBe('left');
    expect(labelSide(94.5, 100, 25, 70, 180, 180)).toBe('above');
    // 480x320 held sideways: a 176 px view, 2 x (25 + 70) is more
    expect(labelSide(88, 100, 25, 70, 176, 176)).toBe('above');
    expect(labelSide(88, 25 + LABEL_HEIGHT, 25, 70, 176, 176)).toBe('above');
    expect(labelSide(88, 25 + LABEL_HEIGHT - 1, 25, 70, 176, 176)).toBe('below');
  });

  it('knows where SelectionRing.vue puts a label beside the ring', () => {
    const css = readFileSync(new URL('./components/SelectionRing.vue', import.meta.url), 'utf8');
    expect(/\.label \{\s*top: -(\d+)px;/.exec(css)?.[1]).toBe(String(LABEL_RISE));
    expect(LABEL_RISE).toBe(14);
  });

  it('goes below or above at the top or bottom edge of a zoomed-in view', () => {
    // 844x390 zoomed in: a 289 px high view, a cell 10 px from its top or bottom
    expect(labelSide(100, 10, 25, 70, 428, 289)).toBe('below');
    expect(labelSide(100, LABEL_RISE, 25, 70, 428, 289)).toBe('right');
    expect(labelSide(100, 279, 25, 70, 428, 289)).toBe('above');
    expect(labelSide(100, 289 - LABEL_HEIGHT + LABEL_RISE, 25, 70, 428, 289)).toBe('right');
  });

  it('centres a label above or below on the cell, inside the view', () => {
    expect(labelShift(88, 70, 176)).toBe(-35);
    expect(labelShift(20, 70, 176)).toBe(-20);
    expect(labelShift(160, 70, 176)).toBe(-54);
  });
});

describe('ringSize', () => {
  it('is at least 34 px and grows with the cells', () => {
    expect(ringSize(5)).toBe(34);
    expect(ringSize(40)).toBe(58);
  });
});
