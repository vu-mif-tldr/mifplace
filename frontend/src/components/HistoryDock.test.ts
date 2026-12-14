// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils';
import type { HistoryPage } from '@mifplace/shared';
import HistoryDock from './HistoryDock.vue';
import { SignedOutError, getHistory } from '../api';
import { HistoryCache, type CacheStore } from '../historyCache';
import { texts } from '../texts';
import { HistoryLog, SPEEDS_MS, UNPAINTED, toDateTimeInput } from '../timelapse';

vi.mock('../api', async (original) => ({
  ...(await original<typeof import('../api')>()),
  getHistory: vi.fn(),
}));

const MINUTE = 60_000;
const T0 = new Date(2026, 11, 1, 10, 0).getTime();

// Ten pixels a minute apart on a canvas of 2 × 5: cell i gets color i % 3 at minute i. Played a
// minute a second, the history takes 9 s.
function tenMinutes(): HistoryPage {
  const positions = [...Array(10).keys()];
  return {
    positions,
    colorIds: positions.map((i) => i % 3),
    timeDeltas: positions.map((i) => (i === 0 ? T0 : MINUTE)),
    eventId: 10,
    timestamp: T0 + 9 * MINUTE,
    lastEventId: 10,
  };
}

// The clock of the page: frames run when the test says, at the time it says
let now = 0;
let frames: FrameRequestCallback[] = [];
function advance(ms: number) {
  now += ms;
  const due = frames;
  frames = [];
  for (const frame of due) frame(now);
}

beforeEach(() => {
  now = 1000;
  frames = [];
  vi.spyOn(window.performance, 'now').mockImplementation(() => now);
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((frame) => {
    frames.push(frame);
    return frames.length;
  });
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => (frames = []));
  vi.mocked(getHistory).mockResolvedValue(tenMinutes());
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

async function dock(log = new HistoryLog(), cache?: HistoryCache) {
  const draw = vi.fn<(pixels: Int32Array) => void>();
  const wrapper = mount(HistoryDock, {
    props: { log, size: { width: 2, height: 5 }, draw, cache },
    attachTo: document.body,
  });
  await flushPromises();
  // The cells of the last frame drawn
  const frame = () => [...draw.mock.lastCall![0]];
  return { wrapper, draw, frame, log };
}

const painted = (count: number) =>
  [...Array(10).keys()].map((i) => (i < count ? i % 3 : UNPAINTED));

describe('HistoryDock', () => {
  it('reads the history, then shows its first frame paused, the whole log as the period', async () => {
    let resolve: (page: HistoryPage) => void = () => {};
    vi.mocked(getHistory).mockReturnValue(new Promise((done) => (resolve = done)));
    const draw = vi.fn();
    const wrapper = mount(HistoryDock, {
      props: { log: new HistoryLog(), size: { width: 2, height: 5 }, draw },
    });
    expect(wrapper.text()).toContain(texts.historyLoading(0));

    resolve(tenMinutes());
    await flushPromises();
    expect(wrapper.find('.progress').exists()).toBe(false);
    // The first event is on the first minute of the period: it is on the first frame
    expect([...draw.mock.lastCall![0]]).toEqual(painted(1));
    expect(wrapper.get('.playback').text()).toBe('0:00 / 0:09');
    expect(wrapper.get('.play').attributes('aria-label')).toBe(texts.play);
    const [from, to] = wrapper.findAll('input[type="datetime-local"]');
    expect((from.element as HTMLInputElement).value).toBe(toDateTimeInput(T0));
    expect((to.element as HTMLInputElement).value).toBe(toDateTimeInput(T0 + 10 * MINUTE));
    expect((wrapper.get('select').element as HTMLSelectElement).value).toBe(String(SPEEDS_MS[0]));
    wrapper.unmount();
  });

  it('plays the history at its speed and stops at the end; play again starts over', async () => {
    const { wrapper, frame } = await dock();
    await wrapper.get('.play').trigger('click');
    expect(wrapper.get('.play').attributes('aria-label')).toBe(texts.pause);

    advance(16);
    advance(4500);
    await flushPromises();
    // 4.5 s at a minute a second: the pixels of minutes 0 to 4
    expect(frame()).toEqual(painted(5));
    expect(wrapper.get('.playback').text()).toBe('0:04 / 0:09');

    advance(10_000);
    await flushPromises();
    expect(frame()).toEqual(painted(10));
    expect(frames).toHaveLength(0);
    expect(wrapper.get('.play').attributes('aria-label')).toBe(texts.replayAgain);

    await wrapper.get('.play').trigger('click');
    expect(frame()).toEqual(painted(1));
    wrapper.unmount();
  });

  it('pauses, and shows any moment from the slider', async () => {
    const { wrapper, frame } = await dock();
    await wrapper.get('.play').trigger('click');
    advance(16);
    await wrapper.get('.play').trigger('click');
    expect(frames).toHaveLength(0);

    const slider = wrapper.get('input[type="range"]');
    await slider.setValue(String(6.5 * MINUTE));
    expect(frame()).toEqual(painted(7));
    expect(slider.attributes('aria-valuetext')).toBe(texts.moment(T0 + 6 * MINUTE));

    // Back: from the empty canvas again
    await slider.setValue('0');
    expect(frame()).toEqual(painted(1));
    wrapper.unmount();
  });

  it('keeps the frame when the speed changes', async () => {
    const { wrapper, frame } = await dock();
    await wrapper.get('input[type="range"]').setValue(String(3 * MINUTE));
    await wrapper.get('select').setValue(String(SPEEDS_MS[1]));
    expect(frame()).toEqual(painted(4));
    // Ten minutes a second: the same nine minutes play in 0.9 s, the frame at 0.3 s of them
    expect(wrapper.get('.playback').text()).toBe('0:00 / 0:01');
    wrapper.unmount();
  });

  it('plays a shorter period from its first frame, and refuses one that ends before it starts', async () => {
    const { wrapper, frame } = await dock();
    const [from, to] = wrapper.findAll('input[type="datetime-local"]');

    await from.setValue(toDateTimeInput(T0 + 5 * MINUTE));
    await from.trigger('change');
    // The canvas as it was at minute 5: the pixels before it, and the one on it
    expect(frame()).toEqual(painted(6));
    expect(wrapper.get('.playback').text()).toBe('0:00 / 0:04');

    await to.setValue(toDateTimeInput(T0 + MINUTE));
    await to.trigger('change');
    expect((to.element as HTMLInputElement).value).toBe(toDateTimeInput(T0 + 10 * MINUTE));
    expect(wrapper.get('.playback').text()).toBe('0:00 / 0:04');
    wrapper.unmount();
  });

  it('plays and pauses with the space bar, unless a control has the focus', async () => {
    const { wrapper } = await dock();
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    await flushPromises();
    expect(wrapper.get('.play').attributes('aria-label')).toBe(texts.pause);

    wrapper
      .get('select')
      .element.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    await flushPromises();
    expect(wrapper.get('.play').attributes('aria-label')).toBe(texts.pause);
    wrapper.unmount();
    // Unmounted: the clock stops
    expect(frames).toHaveLength(0);
  });

  it('says when the history failed to load and reads it again on retry', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(getHistory).mockRejectedValueOnce(new Error('Could not load the history'));
    const { wrapper, draw } = await dock();
    expect(wrapper.get('[role="alert"]').text()).toBe(texts.historyFailed);
    expect(draw).not.toHaveBeenCalled();

    await wrapper.get('.status .chip').trigger('click');
    await flushPromises();
    expect(wrapper.find('[role="alert"]').exists()).toBe(false);
    expect(draw).toHaveBeenCalled();
    wrapper.unmount();
  });

  it('says so when nothing was painted yet', async () => {
    vi.mocked(getHistory).mockResolvedValue({
      positions: [],
      colorIds: [],
      timeDeltas: [],
      eventId: 0,
      timestamp: 0,
      lastEventId: 0,
    });
    const { wrapper } = await dock();
    expect(wrapper.text()).toContain(texts.historyEmpty);
    expect(wrapper.find('.play').exists()).toBe(false);
    expect(wrapper.find('button.back').exists()).toBe(true);
    wrapper.unmount();
  });

  describe('with the copy of the log in the browser', () => {
    function memoryStore(): CacheStore {
      const entries = new Map<string, unknown>();
      return {
        get: async (key) => entries.get(key),
        write: async (added, clear) => {
          if (clear) entries.clear();
          for (const [key, value] of added) entries.set(key, value);
        },
      };
    }

    it('reads only what came since the copy, and keeps the copy up to date', async () => {
      const store = memoryStore();
      // An earlier visit read the first six minutes
      const first = tenMinutes();
      const earlier = new HistoryLog();
      earlier.append({
        ...first,
        positions: first.positions.slice(0, 6),
        colorIds: first.colorIds.slice(0, 6),
        timeDeltas: first.timeDeltas.slice(0, 6),
        eventId: 6,
        timestamp: T0 + 5 * MINUTE,
      });
      await new HistoryCache(store).save(earlier);

      // This visit: the server has the other four
      vi.mocked(getHistory).mockImplementation(async (after) => ({
        ...first,
        positions: first.positions.slice(after.eventId),
        colorIds: first.colorIds.slice(after.eventId),
        timeDeltas: first.timeDeltas.slice(after.eventId),
      }));
      const log = new HistoryLog();
      const draw = vi.fn<(pixels: Int32Array) => void>();
      const wrapper = mount(HistoryDock, {
        props: { log, size: { width: 2, height: 5 }, draw, cache: new HistoryCache(store) },
      });
      await flushPromises();
      expect(getHistory).toHaveBeenCalledTimes(1);
      expect(getHistory).toHaveBeenCalledWith({ eventId: 6, timestamp: T0 + 5 * MINUTE });
      expect(log.length).toBe(10);
      expect(wrapper.get('.playback').text()).toBe('0:00 / 0:09');

      // The next visit has all ten in the copy
      const next = new HistoryLog();
      expect(await new HistoryCache(store).restore(next)).toBe(true);
      expect(next.length).toBe(10);
      expect(next.checkpoint).toEqual(log.checkpoint);
      wrapper.unmount();
    });

    it('keeps what was read when the reading failed half way', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const store = memoryStore();
      const first = tenMinutes();
      vi.mocked(getHistory)
        .mockResolvedValueOnce({
          ...first,
          positions: first.positions.slice(0, 4),
          colorIds: first.colorIds.slice(0, 4),
          timeDeltas: first.timeDeltas.slice(0, 4),
          eventId: 4,
          timestamp: T0 + 3 * MINUTE,
        })
        .mockRejectedValueOnce(new Error('Could not load the history'));
      const { wrapper } = await dock(new HistoryLog(), new HistoryCache(store));
      expect(wrapper.find('[role="alert"]').exists()).toBe(true);
      const next = new HistoryLog();
      await new HistoryCache(store).restore(next);
      expect(next.length).toBe(4);
      wrapper.unmount();
    });
  });

  it('tells the page when the session is gone', async () => {
    vi.mocked(getHistory).mockRejectedValue(new SignedOutError());
    const { wrapper } = await dock();
    expect(wrapper.emitted('signedOut')).toHaveLength(1);
    wrapper.unmount();
  });
});
