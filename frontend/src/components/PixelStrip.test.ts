// @vitest-environment happy-dom
import { mount } from '@vue/test-utils';
import {
  SIDE_LAYOUT_QUERY,
  STRIP_PHONE_CELL,
  STRIP_PHONE_ROWS,
  STRIP_SIDE_CELL,
  STRIP_SIDE_ROWS,
} from '../layout';
import { GAP, holeDistance } from '../strip';
import PixelStrip from './PixelStrip.vue';

// happy-dom measures nothing: the width comes from a stubbed ResizeObserver, the layout from a
// stubbed matchMedia that the test turns on and off
let resize: (width: number) => void = () => {};
let side = false;
const listeners = new Set<() => void>();

beforeEach(() => {
  side = false;
  listeners.clear();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: (entries: { contentRect: { width: number } }[]) => void) {
        resize = (width) => callback([{ contentRect: { width } }]);
      }
      observe() {}
      disconnect() {}
    }
  );
  vi.stubGlobal('matchMedia', (query: string) => ({
    get matches() {
      return query === SIDE_LAYOUT_QUERY && side;
    },
    addEventListener: (_: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
  }));
  window.innerHeight = 390;
});
afterEach(() => vi.unstubAllGlobals());

const viewBox = (wrapper: ReturnType<typeof mount>) =>
  wrapper.get('svg').attributes('viewBox')!.split(' ').map(Number);
const columns = (wrapper: ReturnType<typeof mount>) => viewBox(wrapper)[2];
const rows = (wrapper: ReturnType<typeof mount>) => viewBox(wrapper)[3];

describe('PixelStrip', () => {
  it('fits again when the side layout turns on or off at the same width', async () => {
    const wrapper = mount(PixelStrip);
    resize(844);
    await wrapper.vm.$nextTick();
    expect(columns(wrapper)).toBe(Math.round(844 / STRIP_PHONE_CELL));
    expect(rows(wrapper)).toBe(STRIP_PHONE_ROWS);

    side = true;
    listeners.forEach((listener) => listener());
    await wrapper.vm.$nextTick();
    expect(columns(wrapper)).toBe(Math.round(844 / STRIP_SIDE_CELL));
    expect(rows(wrapper)).toBe(STRIP_SIDE_ROWS);

    side = false;
    listeners.forEach((listener) => listener());
    await wrapper.vm.$nextTick();
    expect(columns(wrapper)).toBe(Math.round(844 / STRIP_PHONE_CELL));
  });

  it('keeps its pixels off the holes given in px', async () => {
    // 360 px: 23 columns of about 15.7 px, four rows. The holes: the name and the count
    const cell = 360 / Math.round(360 / STRIP_PHONE_CELL);
    const holes = [
      { left: 0, top: 22, right: 160, bottom: 58 },
      { left: 212, top: 22, right: 360, bottom: 58 },
    ];
    const wrapper = mount(PixelStrip, { props: { holes } });
    resize(360);
    await wrapper.vm.$nextTick();
    const drawn = wrapper.findAll('rect').map((rect) => ({
      x: Number(rect.attributes('x')),
      y: Number(rect.attributes('y')),
    }));
    expect(drawn.length).toBeGreaterThan(0);
    const inCells = holes.map(({ left, top, right, bottom }) => ({
      left: left / cell,
      top: top / cell,
      right: right / cell,
      bottom: bottom / cell,
    }));
    for (const { x, y } of drawn) expect(holeDistance(x, y, inCells)).toBeGreaterThanOrEqual(GAP);
  });

  it('stops listening once it is gone', () => {
    const wrapper = mount(PixelStrip);
    expect(listeners.size).toBe(1);
    wrapper.unmount();
    expect(listeners.size).toBe(0);
  });
});
