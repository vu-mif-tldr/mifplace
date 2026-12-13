// @vitest-environment happy-dom
import { mount } from '@vue/test-utils';
import ActivityTicker from './ActivityTicker.vue';
import { BELT_SPEED } from '../belt';
import { MAX_BATCH_FOR_BLOOMS } from '../blooms';
import { INK } from '../glow';
import { authTexts, texts } from '../texts';

// The belt runs on requestAnimationFrame: the test runs the frames itself. happy-dom measures
// nothing: the strip gets its width from a fake ResizeObserver, every message is WIDTH px wide.
const STRIP = 800;
const WIDTH = 100;

let frames: ((time: number) => void)[] = [];
let clock = 0;
let resizeCallback: (entries: { contentRect: { width: number } }[]) => void = () => {};

class FakeResizeObserver {
  constructor(callback: typeof resizeCallback) {
    resizeCallback = callback;
  }
  observe() {}
  disconnect() {}
}

beforeEach(() => {
  frames = [];
  clock = 0;
  vi.stubGlobal('ResizeObserver', FakeResizeObserver);
  vi.stubGlobal('requestAnimationFrame', (callback: (time: number) => void) => {
    frames.push(callback);
    return frames.length;
  });
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.spyOn(window.performance, 'now').mockImplementation(() => clock);
  Object.defineProperty(window.HTMLElement.prototype, 'offsetWidth', {
    configurable: true,
    get: () => WIDTH,
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// Runs the animation for `seconds` in frames of 1/60 s
async function run(wrapper: ReturnType<typeof ticker>, seconds: number) {
  for (let t = 0; t < seconds; t += 1 / 60) {
    clock += 1000 / 60;
    const due = frames;
    frames = [];
    for (const callback of due) callback(clock);
    // Vue draws between two frames, as the browser does
    await wrapper.vm.$nextTick();
  }
}

function ticker() {
  const wrapper = mount(ActivityTicker);
  resizeCallback([{ contentRect: { width: STRIP } }]);
  return wrapper;
}

type Wrapper = ReturnType<typeof ticker>;
const items = (wrapper: Wrapper) => wrapper.findAll('li');
const texts_ = (wrapper: Wrapper) => items(wrapper).map((li) => li.text().replace(/\s+/g, ' '));
const quiet = (wrapper: Wrapper) => wrapper.find('.quiet').exists();
const red = (x: number, y = x) => ({ x, y, color: '#FF0000' });
// "Dabar ramu..." waits this long after the last new pixel, s
const QUIET_AFTER = 10;
const left = (li: ReturnType<Wrapper['findAll']>[number]) =>
  Number(/translateX\((-?[\d.]+)px\)/.exec(li.attributes('style') ?? '')?.[1]);

describe('ActivityTicker', () => {
  it('starts with "Dabar ramu..." at the left edge and nothing on the belt', async () => {
    const wrapper = ticker();
    await run(wrapper, 2 / 60);
    expect(quiet(wrapper)).toBe(true);
    expect(wrapper.get('.quiet').text()).toBe(texts.quiet);
    expect(items(wrapper)).toHaveLength(0);
  });

  it('shows the logo of the university at the right end, saying the project is not its own', () => {
    const wrapper = ticker();
    const vu = wrapper.get('.vu');
    expect(vu.attributes('title')).toBe(authTexts.disclaimer);
    expect(vu.get('img').attributes('alt')).toBe('Vilniaus universitetas');
  });

  it('shows a new pixel as "+1 ●" in its colour with a contrasting outline, without its place', async () => {
    const wrapper = ticker();
    await run(wrapper, 2 / 60);
    wrapper.vm.announce([
      { x: 4, y: 7, color: '#FFF200' },
      { x: 5, y: 7, color: '#000000' },
    ]);
    await run(wrapper, 2 / 60);
    expect(texts_(wrapper)).toEqual(['+1', '+1']);
    const dots = wrapper.findAll('.dot');
    expect(dots[0].attributes('style')).toContain(`border-color: ${INK}`);
    expect(dots[1].attributes('style')).toContain('background: #000000');
    expect(dots[1].attributes('style')).toContain('border-color: #ffffff');
  });

  it('sends "Dabar ramu..." away when a new pixel comes', async () => {
    const wrapper = ticker();
    await run(wrapper, 2 / 60);
    wrapper.vm.announce([red(1)]);
    await run(wrapper, 1 / 60);
    expect(quiet(wrapper)).toBe(false);
  });

  it('pushes the belt so a new pixel is fully in view in a fraction of a second', async () => {
    const wrapper = ticker();
    await run(wrapper, 2 / 60);
    wrapper.vm.announce([
      red(1),
      { x: 2, y: 2, color: '#FFF200' },
      { x: 3, y: 3, color: '#000000' },
    ]);
    await run(wrapper, 0.3);
    const all = items(wrapper);
    expect(all).toHaveLength(3);
    const last = all[2];
    expect(left(last) + WIDTH).toBeLessThanOrEqual(STRIP);
    expect(left(last) + WIDTH).toBeGreaterThan(STRIP - 30);
  });

  it('then runs to the left at the normal speed', async () => {
    const wrapper = ticker();
    await run(wrapper, 2 / 60);
    wrapper.vm.announce([red(1)]);
    await run(wrapper, 0.5);
    const before = left(items(wrapper)[0]);
    await run(wrapper, 1);
    expect(before - left(items(wrapper)[0])).toBeCloseTo(BELT_SPEED, -1);
  });

  it('does not announce a catch-up batch', async () => {
    const wrapper = ticker();
    await run(wrapper, 2 / 60);
    wrapper.vm.announce(Array.from({ length: MAX_BATCH_FOR_BLOOMS + 1 }, (_, i) => red(i, 0)));
    await run(wrapper, 2 / 60);
    expect(items(wrapper)).toHaveLength(0);
    expect(quiet(wrapper)).toBe(true);
  });

  it('brings "Dabar ramu..." back once the last pixel has left and it has been quiet a while', async () => {
    const wrapper = ticker();
    await run(wrapper, 2 / 60);
    wrapper.vm.announce([red(1)]);
    // Quiet long enough, but the pixel is still in view
    await run(wrapper, QUIET_AFTER);
    expect(items(wrapper)).toHaveLength(1);
    expect(quiet(wrapper)).toBe(false);
    // It has left
    await run(wrapper, STRIP / BELT_SPEED - QUIET_AFTER + 0.5);
    expect(items(wrapper)).toHaveLength(0);
    expect(quiet(wrapper)).toBe(true);
  });

  it('counts another pixel of the same colour on the message already in view', async () => {
    const wrapper = ticker();
    await run(wrapper, 2 / 60);
    wrapper.vm.announce([red(1)]);
    await run(wrapper, 1);
    // Any case of the same code is the same colour
    wrapper.vm.announce([{ x: 2, y: 2, color: '#ff0000' }]);
    await run(wrapper, 2 / 60);
    expect(texts_(wrapper)).toEqual(['+2']);
    expect(wrapper.get('.count').classes()).toContain('grew');
  });

  it('counts the pixels of one colour in one batch on one message', async () => {
    const wrapper = ticker();
    await run(wrapper, 2 / 60);
    wrapper.vm.announce([red(1), { x: 2, y: 2, color: '#FFF200' }, red(3)]);
    await run(wrapper, 2 / 60);
    expect(texts_(wrapper)).toEqual(['+2', '+1']);
    expect(wrapper.findAll('.count').map((count) => count.classes().includes('grew'))).toEqual([
      true,
      false,
    ]);
  });

  it('counts on a message that is still waiting to be measured', async () => {
    const wrapper = ticker();
    await run(wrapper, 2 / 60);
    wrapper.vm.announce([red(1)]);
    wrapper.vm.announce([red(2)]);
    await run(wrapper, 2 / 60);
    expect(texts_(wrapper)).toEqual(['+2']);
  });

  it('sends a new message once the one of that colour has begun to leave', async () => {
    const wrapper = ticker();
    await run(wrapper, 2 / 60);
    wrapper.vm.announce([red(1)]);
    // Its left edge passes the left edge of the strip
    await run(wrapper, (STRIP - WIDTH) / BELT_SPEED + 0.2);
    expect(left(items(wrapper)[0])).toBeLessThan(0);
    wrapper.vm.announce([red(2)]);
    await run(wrapper, 2 / 60);
    expect(texts_(wrapper)).toEqual(['+1', '+1']);
  });

  it('waits with "Dabar ramu..." for a while after a pixel that was counted', async () => {
    const wrapper = ticker();
    await run(wrapper, 2 / 60);
    wrapper.vm.announce([red(1)]);
    await run(wrapper, QUIET_AFTER - 1);
    wrapper.vm.announce([red(2)]);
    // The message has left, but the last pixel came less than QUIET_AFTER ago
    await run(wrapper, STRIP / BELT_SPEED - QUIET_AFTER + 2);
    expect(items(wrapper)).toHaveLength(0);
    expect(quiet(wrapper)).toBe(false);
    await run(wrapper, QUIET_AFTER);
    expect(quiet(wrapper)).toBe(true);
  });
});
