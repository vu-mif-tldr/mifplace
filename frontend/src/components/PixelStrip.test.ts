// @vitest-environment happy-dom
import { mount } from '@vue/test-utils';
import { SIDE_LAYOUT_QUERY, STRIP_PHONE_CELL, STRIP_SIDE_CELL } from '../layout';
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

const columns = (wrapper: ReturnType<typeof mount>) =>
  Number(wrapper.get('svg').attributes('viewBox')!.split(' ')[2]);

describe('PixelStrip', () => {
  it('fits again when the side layout turns on or off at the same width', async () => {
    const wrapper = mount(PixelStrip);
    resize(844);
    await wrapper.vm.$nextTick();
    expect(columns(wrapper)).toBe(Math.round(844 / STRIP_PHONE_CELL));

    side = true;
    listeners.forEach((listener) => listener());
    await wrapper.vm.$nextTick();
    expect(columns(wrapper)).toBe(Math.round(844 / STRIP_SIDE_CELL));

    side = false;
    listeners.forEach((listener) => listener());
    await wrapper.vm.$nextTick();
    expect(columns(wrapper)).toBe(Math.round(844 / STRIP_PHONE_CELL));
  });

  it('stops listening once it is gone', () => {
    const wrapper = mount(PixelStrip);
    expect(listeners.size).toBe(1);
    wrapper.unmount();
    expect(listeners.size).toBe(0);
  });
});
