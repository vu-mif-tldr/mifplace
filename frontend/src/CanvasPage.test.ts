// @vitest-environment happy-dom
import { flushPromises, mount } from '@vue/test-utils';
import CanvasPage from './CanvasPage.vue';
import {
  CooldownError,
  LockedError,
  SignedOutError,
  getCanvas,
  getCanvasSize,
  getCooldown,
  getEvents,
  getHistory,
  getPalette,
  placePixel,
} from './api';
import { getSession } from './auth';
import { connectLive, type LiveHandlers } from './live';
import { NEUTRAL_GLOW } from './glow';
import { texts } from './texts';
import ActivityTicker from './components/ActivityTicker.vue';
import CanvasNotice from './components/CanvasNotice.vue';
import CanvasView from './components/CanvasView.vue';
import HistoryDock from './components/HistoryDock.vue';
import LoadState from './components/LoadState.vue';
import PaletteDock from './components/PaletteDock.vue';
import SelectionRing from './components/SelectionRing.vue';
import TopBar from './components/TopBar.vue';
import TopLights from './components/TopLights.vue';

vi.mock('@clerk/vue', () => ({
  Show: { props: ['when'], template: '<slot />' },
  UserButton: { template: '<div class="clerk-user-button" />' },
}));

// The page against a fake server: the API calls and the live connection are mocked
vi.mock('./api', async (original) => ({
  // The real SignedOutError and CooldownError: the page tells them apart with instanceof
  ...(await original<typeof import('./api')>()),
  getPalette: vi.fn(),
  getCanvasSize: vi.fn(),
  getCanvas: vi.fn(),
  getCooldown: vi.fn(),
  placePixel: vi.fn(),
  getHistory: vi.fn(),
}));
vi.mock('./auth', () => ({ getSession: vi.fn() }));

const user = { email: 'ona@vu.lt', role: 'user' as const };
const admin = { email: 'admin@mif.vu.lt', role: 'admin' as const };
vi.mock('./live', () => ({ connectLive: vi.fn() }));

const palette = [
  { id: 0, color: '#000000' },
  { id: 9, color: '#00A2E8' },
];
const snapshot = { pixels: [-1, -1, -1, -1], eventId: 5, timestamp: 1000 };
// The answer to a pixel
const placed = {
  success: true as const,
  eventId: 6,
  cooldownMs: 0,
  nextPlacementAt: null,
  retryAfterMs: 0,
};
// The state of GET /api/cooldown: a cooldown of `cooldownMs`, `retryAfterMs` of it left
const cooldown = (cooldownMs: number, retryAfterMs: number) => ({
  cooldownMs,
  retryAfterMs,
  nextPlacementAt: retryAfterMs > 0 ? 1_760_000_000_000 : null,
});

// The whole history of GET /api/history in one page: two pixels a second apart
const history = {
  positions: [1, 2],
  colorIds: [9, 0],
  timeDeltas: [1_000, 1_000],
  eventId: 2,
  timestamp: 2_000,
  lastEventId: 2,
};

let handlers: LiveHandlers;
const close = vi.fn();

class FakeResizeObserver {
  observe() {}
  disconnect() {}
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', FakeResizeObserver);
  vi.mocked(getPalette).mockResolvedValue(palette);
  vi.mocked(getCanvasSize).mockResolvedValue({ width: 2, height: 2 });
  vi.mocked(getCanvas).mockResolvedValue(snapshot);
  vi.mocked(placePixel).mockResolvedValue(placed);
  vi.mocked(getCooldown).mockResolvedValue(cooldown(60_000, 0));
  vi.mocked(getHistory).mockResolvedValue(history);
  vi.mocked(connectLive).mockImplementation((_checkpoint, given) => {
    handlers = given;
    given.onState?.('connecting');
    return { checkpoint: _checkpoint, state: 'connecting', close };
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

async function page(signedIn: typeof user | typeof admin = user) {
  const wrapper = mount(CanvasPage, { props: { user: signedIn }, attachTo: document.body });
  await flushPromises();
  return wrapper;
}

const pick = (wrapper: Awaited<ReturnType<typeof page>>, x: number, y: number) =>
  wrapper.getComponent(CanvasView).vm.$emit('pick', { x, y });

// What is said over the canvas: a refusal of the last pixel (alert) or a note, '' for none
const noticeOf = (wrapper: Awaited<ReturnType<typeof page>>) =>
  wrapper.getComponent(CanvasNotice).props() as { message: string; alert: boolean };

describe('CanvasPage', () => {
  it('loads the canvas and follows it from the snapshot checkpoint', async () => {
    const wrapper = await page();
    expect(wrapper.findComponent(LoadState).exists()).toBe(false);
    // Polling GET /api/events when the socket is refused again and again (MP-163)
    expect(connectLive).toHaveBeenCalledWith({ eventId: 5, timestamp: 1000 }, expect.any(Object), {
      poll: getEvents,
    });
    expect(wrapper.getComponent(PaletteDock).props('selectedId')).toBe(0);
    wrapper.unmount();
    expect(close).toHaveBeenCalled();
  });

  it('renders the top bar with the Clerk account control', async () => {
    const wrapper = await page();
    const bar = wrapper.getComponent(TopBar);
    expect(bar.find('.clerk-user-button').exists()).toBe(true);
    wrapper.unmount();
  });

  it('says the session is gone when loading the canvas answers 401, without an error screen', async () => {
    vi.mocked(getCanvas).mockRejectedValue(new SignedOutError());
    const wrapper = await page();
    expect(wrapper.emitted('signedOut')).toHaveLength(1);
    expect(connectLive).not.toHaveBeenCalled();
    wrapper.unmount();
  });

  it('says the session is gone when placing a pixel answers 401', async () => {
    const wrapper = await page();
    vi.mocked(placePixel).mockRejectedValue(new SignedOutError());
    await pick(wrapper, 1, 1);
    await pick(wrapper, 1, 1);
    await flushPromises();
    expect(wrapper.emitted('signedOut')).toHaveLength(1);
    expect(noticeOf(wrapper).message).toBe('');
    wrapper.unmount();
  });

  it('asks who is signed in when the server refuses the live connection', async () => {
    const wrapper = await page();
    // The server answers, the session is fine: the connection just keeps trying
    vi.mocked(getSession).mockResolvedValue(user);
    handlers.onRefused?.();
    await flushPromises();
    expect(wrapper.emitted('signedOut')).toBeUndefined();
    // No answer at all: nothing to conclude
    vi.mocked(getSession).mockRejectedValue(new Error('offline'));
    handlers.onRefused?.();
    await flushPromises();
    expect(wrapper.emitted('signedOut')).toBeUndefined();
    // The session ended (signed out elsewhere, a new password, a block)
    vi.mocked(getSession).mockResolvedValue('anonymous');
    handlers.onRefused?.();
    await flushPromises();
    expect(wrapper.emitted('signedOut')).toHaveLength(1);
    wrapper.unmount();
  });

  it('shows the failure and loads again on retry', async () => {
    vi.mocked(getPalette).mockRejectedValueOnce(new Error('down'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const wrapper = await page();
    const state = wrapper.getComponent(LoadState);
    expect(state.props('failed')).toBe(true);

    await state.get('button').trigger('click');
    await flushPromises();
    expect(wrapper.findComponent(LoadState).exists()).toBe(false);
    wrapper.unmount();
  });

  it('picks a cell with one click and places the pixel with a second', async () => {
    const wrapper = await page();
    await wrapper.getComponent(PaletteDock).vm.$emit('select', palette[1]);
    await pick(wrapper, 1, 1);
    expect(wrapper.getComponent(SelectionRing).props('label')).toBe('1, 1');
    expect(placePixel).not.toHaveBeenCalled();

    await pick(wrapper, 1, 1);
    await flushPromises();
    // pos = y * width + x, and the palette id, not the index
    expect(placePixel).toHaveBeenCalledWith(3, 9);
    // Placed: the cell is let go, so the ring and the loupe close
    expect(wrapper.findComponent(SelectionRing).exists()).toBe(false);
    expect(wrapper.getComponent(PaletteDock).props('canPlace')).toBe(false);
    wrapper.unmount();
  });

  it('picks a cell with the arrow keys on the canvas and places with Enter there (MP-159)', async () => {
    const wrapper = await page();
    const canvas = wrapper.get('canvas').element as HTMLCanvasElement;
    // Each key after the page has updated, as between two key presses in a browser
    const press = async (key: string) => {
      canvas.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
      await flushPromises();
    };
    canvas.focus();
    expect(document.activeElement).toBe(canvas);

    await pick(wrapper, 0, 0);
    await press('ArrowRight');
    await press('ArrowDown');
    // Moving picks, it never places
    expect(wrapper.getComponent(SelectionRing).props('label')).toBe('1, 1');
    expect(placePixel).not.toHaveBeenCalled();

    await press('Enter');
    expect(placePixel).toHaveBeenCalledWith(3, 0);
    wrapper.unmount();
  });

  it('places with Enter and lets go of the cell with Escape', async () => {
    const wrapper = await page();
    await pick(wrapper, 0, 1);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    await flushPromises();
    expect(placePixel).toHaveBeenCalledWith(2, 0);
    expect(wrapper.findComponent(SelectionRing).exists()).toBe(false);

    await pick(wrapper, 1, 0);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await flushPromises();
    expect(wrapper.findComponent(SelectionRing).exists()).toBe(false);
    expect(placePixel).toHaveBeenCalledTimes(1);
    wrapper.unmount();
  });

  it('keeps the cell picked while the pixel was on its way', async () => {
    let answer = () => {};
    vi.mocked(placePixel).mockImplementationOnce(
      () => new Promise<typeof placed>((resolve) => (answer = () => resolve(placed)))
    );
    const wrapper = await page();
    await pick(wrapper, 0, 0);
    await pick(wrapper, 0, 0);
    await pick(wrapper, 1, 1);
    answer();
    await flushPromises();
    expect(wrapper.getComponent(SelectionRing).props('label')).toBe('1, 1');
    wrapper.unmount();
  });

  it('lets go of the cell on a click beside the canvas', async () => {
    const wrapper = await page();
    await pick(wrapper, 0, 1);
    expect(wrapper.findComponent(SelectionRing).exists()).toBe(true);
    // happy-dom measures nothing: the 2x2 canvas is 1 px per cell from the viewport corner,
    // so 5, 5 is beside it
    await wrapper.get('canvas.canvas').trigger('click', { clientX: 5, clientY: 5 });
    expect(wrapper.findComponent(SelectionRing).exists()).toBe(false);
    wrapper.unmount();
  });

  it('tells when the pixel was not placed', async () => {
    vi.mocked(placePixel).mockRejectedValueOnce(new Error('400'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const wrapper = await page();
    await pick(wrapper, 0, 0);
    await pick(wrapper, 0, 0);
    await flushPromises();
    expect(noticeOf(wrapper)).toMatchObject({ message: texts.placeFailed, alert: true });
    // Not placed: the cell stays picked, to try again
    expect(wrapper.findComponent(SelectionRing).exists()).toBe(true);
    wrapper.unmount();
  });

  it('says why when the area is locked, and logs no error', async () => {
    vi.mocked(placePixel).mockRejectedValueOnce(new LockedError({ x0: 0, y0: 0, x1: 1, y1: 1 }));
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const wrapper = await page();
    await pick(wrapper, 0, 0);
    await pick(wrapper, 0, 0);
    await flushPromises();
    const message = 'Sritis (0, 0)–(1, 1) užrakinta. Pasirink kitą langelį.';
    expect(texts.locked(0, 0, 1, 1)).toBe(message);
    expect(noticeOf(wrapper).message).toBe(message);
    expect(wrapper.text()).toContain(message);
    expect(logged).not.toHaveBeenCalled();
    // The cell is let go: no pixel can go there, so the button does not offer one
    expect(wrapper.findComponent(SelectionRing).exists()).toBe(false);
    // Another cell of the same area says so at once, before any wait, as a hint, not a
    // refusal: the lock may have been lifted since, the server decides. It stays picked.
    await pick(wrapper, 1, 1);
    expect(noticeOf(wrapper)).toMatchObject({
      message: 'Sritis (0, 0)–(1, 1) buvo užrakinta. Gali bandyti dar kartą.',
      alert: false,
    });
    expect(wrapper.findComponent(SelectionRing).exists()).toBe(true);
    // Another cell of it says so again; a cell outside it says nothing
    await pick(wrapper, 0, 1);
    expect(wrapper.getComponent(CanvasNotice).props('stamp')).toBe('0,1');
    await pick(wrapper, 2, 2);
    expect(noticeOf(wrapper).message).toBe('');
    wrapper.unmount();
  });

  it('forgets a locked area once a pixel was placed in it: the lock was lifted', async () => {
    vi.mocked(placePixel).mockRejectedValueOnce(new LockedError({ x0: 0, y0: 0, x1: 1, y1: 1 }));
    const wrapper = await page();
    await pick(wrapper, 0, 0);
    await pick(wrapper, 0, 0);
    await flushPromises();
    // Lifted meanwhile: the next try is placed
    await pick(wrapper, 1, 1);
    await pick(wrapper, 1, 1);
    await flushPromises();
    expect(noticeOf(wrapper).message).toBe('');
    await pick(wrapper, 0, 0);
    expect(noticeOf(wrapper).message).toBe('');
    wrapper.unmount();
  });

  describe('the countdown to the next pixel', () => {
    // The countdown runs on performance.now(); here it follows the fake clock
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
      vi.spyOn(window.performance, 'now').mockImplementation(() => Date.now());
    });
    afterEach(() => {
      vi.useRealTimers();
      vi.restoreAllMocks();
    });

    const dockOf = (wrapper: Awaited<ReturnType<typeof page>>) => wrapper.getComponent(PaletteDock);

    it('is read on load, so a reload keeps it, and waits with placing until it ends', async () => {
      vi.mocked(getCooldown).mockResolvedValue(cooldown(60_000, 45_000));
      const wrapper = await page();
      const dock = dockOf(wrapper);
      expect(getCooldown).toHaveBeenCalledTimes(1);
      expect(dock.props('placeLabel')).toBe(texts.nextPixelIn(45_000));
      expect(dock.props('cooldown')).toMatchObject({ fromPercent: 25, durationMs: 45_000 });
      expect(dock.props('announcement')).toBe(texts.cooldown(45_000));

      // Cells can still be picked, but not placed: not with a second click, nor with Enter
      await pick(wrapper, 1, 1);
      expect(wrapper.getComponent(SelectionRing).props('label')).toBe('1, 1');
      expect(dock.props('canPlace')).toBe(false);
      await pick(wrapper, 1, 1);
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      dock.vm.$emit('place');
      await flushPromises();
      expect(placePixel).not.toHaveBeenCalled();

      // The button counts down
      vi.advanceTimersByTime(1_000);
      await flushPromises();
      expect(dock.props('placeLabel')).toBe(texts.nextPixelIn(44_000));

      // Over: the button places again, and screen readers hear it
      vi.advanceTimersByTime(44_000);
      await flushPromises();
      expect(dock.props('canPlace')).toBe(true);
      expect(dock.props('placeLabel')).toBe(texts.place(1, 1));
      expect(dock.props('cooldown')).toBeNull();
      expect(dock.props('announcement')).toBe(texts.cooldownOver);
      await pick(wrapper, 1, 1);
      await flushPromises();
      expect(placePixel).toHaveBeenCalledWith(3, 0);
      wrapper.unmount();
    });

    it('starts when the pixel is placed, from the answer to the pixel', async () => {
      const wrapper = await page();
      const dock = dockOf(wrapper);
      expect(dock.props('cooldown')).toBeNull();

      // A retried request answers with the first pixel: less than the whole cooldown left
      vi.mocked(placePixel).mockResolvedValueOnce({
        ...placed,
        ...cooldown(60_000, 59_200),
      });
      await pick(wrapper, 0, 0);
      await pick(wrapper, 0, 0);
      await flushPromises();
      expect(dock.props('placeLabel')).toBe(texts.nextPixelIn(59_200));
      expect(dock.props('cooldown')).toMatchObject({ durationMs: 59_200 });
      // The answer has it all: no second question to the server
      expect(getCooldown).toHaveBeenCalledTimes(1);
      wrapper.unmount();
    });

    it('has no countdown for an administrator', async () => {
      vi.mocked(getCooldown).mockResolvedValue(cooldown(0, 0));
      const wrapper = await page();
      await pick(wrapper, 0, 0);
      await pick(wrapper, 0, 0);
      await flushPromises();
      await pick(wrapper, 1, 0);
      expect(dockOf(wrapper).props('canPlace')).toBe(true);
      expect(dockOf(wrapper).props('cooldown')).toBeNull();
      wrapper.unmount();
    });

    it('counts down instead of an error when the server refuses the pixel for it', async () => {
      vi.mocked(placePixel).mockRejectedValueOnce(
        new CooldownError(29_500, cooldown(60_000, 29_500))
      );
      const wrapper = await page();
      await pick(wrapper, 0, 0);
      await pick(wrapper, 0, 0);
      await flushPromises();
      const dock = dockOf(wrapper);
      expect(noticeOf(wrapper).message).toBe('');
      expect(dock.props('placeLabel')).toBe(texts.nextPixelIn(29_500));
      // The bar starts where the whole cooldown of 60 s has got to
      expect(dock.props('cooldown')?.fromPercent).toBeCloseTo(50.83);
      expect(getCooldown).toHaveBeenCalledTimes(1);
      // Not placed: the cell stays picked for when the countdown ends
      expect(wrapper.findComponent(SelectionRing).exists()).toBe(true);
      wrapper.unmount();
    });

    it('asks the server again when the tab comes back and after a reconnect', async () => {
      const wrapper = await page();
      const dock = dockOf(wrapper);
      // Placed in another tab meanwhile
      vi.mocked(getCooldown).mockResolvedValue(cooldown(60_000, 20_000));
      document.dispatchEvent(new Event('visibilitychange'));
      await flushPromises();
      expect(getCooldown).toHaveBeenCalledTimes(2);
      expect(dock.props('placeLabel')).toBe(texts.nextPixelIn(20_000));

      // The first connection does not ask; coming back after a break does
      handlers.onState?.('connected');
      await flushPromises();
      expect(getCooldown).toHaveBeenCalledTimes(2);
      vi.mocked(getCooldown).mockResolvedValue(cooldown(60_000, 0));
      handlers.onState?.('reconnecting');
      handlers.onState?.('connected');
      await flushPromises();
      expect(getCooldown).toHaveBeenCalledTimes(3);
      expect(dock.props('cooldown')).toBeNull();

      // A hidden tab does not ask
      vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
      document.dispatchEvent(new Event('visibilitychange'));
      await flushPromises();
      expect(getCooldown).toHaveBeenCalledTimes(3);
      wrapper.unmount();
    });

    it('shows the canvas when the cooldown cannot be read, and tells a 401', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      vi.mocked(getCooldown).mockRejectedValueOnce(new Error('offline'));
      const wrapper = await page();
      expect(wrapper.findComponent(LoadState).exists()).toBe(false);
      expect(wrapper.emitted('signedOut')).toBeUndefined();

      vi.mocked(getCooldown).mockRejectedValueOnce(new SignedOutError());
      document.dispatchEvent(new Event('visibilitychange'));
      await flushPromises();
      expect(wrapper.emitted('signedOut')).toHaveLength(1);
      wrapper.unmount();
    });
  });

  it('blooms where live pixels arrive and dims while reconnecting', async () => {
    const wrapper = await page();
    handlers.onPixels([
      { pos: 1, colorId: 9 },
      { pos: 2, colorId: -1 },
    ]);
    handlers.onState?.('reconnecting');
    await flushPromises();
    const view = wrapper.getComponent(CanvasView);
    expect(view.props('blooms')).toMatchObject([{ x: 1, y: 0, color: '#00a2e8' }]);
    expect(view.props('paused')).toBe(true);
    wrapper.unmount();
  });

  it('shows how many pages are open only while connected', async () => {
    const wrapper = await page();
    const bar = wrapper.getComponent(TopBar);
    handlers.onOnline?.(5);
    await flushPromises();
    // Still connecting: no count yet
    expect(bar.props('online')).toBeNull();

    handlers.onState?.('connected');
    await flushPromises();
    expect(bar.props('online')).toBe(5);

    handlers.onState?.('reconnecting');
    await flushPromises();
    expect(bar.props('online')).toBeNull();
    wrapper.unmount();
  });

  it('lights the page from the top in the colours of live pixels', async () => {
    const wrapper = await page();
    handlers.onPixels([
      { pos: 1, colorId: 9 },
      { pos: 2, colorId: 0 },
    ]);
    await flushPromises();
    // Black shines in the neutral light, as its bloom does
    expect(wrapper.getComponent(TopLights).props('lights')).toMatchObject([
      { color: '#00a2e8' },
      { color: NEUTRAL_GLOW },
    ]);
    wrapper.unmount();
  });

  it('announces live pixels in the ticker, in their real colour', async () => {
    const wrapper = await page();
    handlers.onPixels([
      { pos: 0, colorId: 9 },
      { pos: 1, colorId: 0 },
    ]);
    await flushPromises();
    const ticker = wrapper.getComponent(ActivityTicker);
    const items = ticker.findAll('li');
    expect(items.map((li) => li.text())).toEqual(['+1', '+1']);
    // Black stays black here; only its bloom on the canvas is the neutral light
    expect(items[1].get('.dot').attributes('style')).toContain('background: #000000');
    wrapper.unmount();
  });

  describe('the History mode', () => {
    const openHistory = (wrapper: Awaited<ReturnType<typeof page>>) =>
      wrapper.getComponent(PaletteDock).get('button.history').trigger('click');

    it('is for administrators: a user has no button and reads no history', async () => {
      const wrapper = await page();
      expect(wrapper.getComponent(PaletteDock).find('button.history').exists()).toBe(false);
      expect(getHistory).not.toHaveBeenCalled();
      wrapper.unmount();
    });

    it('opens from the button by the palette: the player instead of the palette', async () => {
      const wrapper = await page(admin);
      await pick(wrapper, 1, 1);
      await openHistory(wrapper);
      await flushPromises();

      expect(getHistory).toHaveBeenCalledWith({ eventId: 0, timestamp: 0 });
      expect(wrapper.getComponent(HistoryDock).isVisible()).toBe(true);
      expect(wrapper.getComponent(PaletteDock).isVisible()).toBe(false);
      expect(wrapper.getComponent(ActivityTicker).isVisible()).toBe(false);
      expect(wrapper.findComponent(CanvasNotice).exists()).toBe(false);
      expect(wrapper.getComponent(CanvasView).props('history')).toBe(true);
      // The picked cell is let go: nothing is placed from the History mode
      expect(wrapper.findComponent(SelectionRing).exists()).toBe(false);
      wrapper.unmount();
    });

    it('places nothing, and live pixels neither bloom nor show in the ticker', async () => {
      const wrapper = await page(admin);
      await openHistory(wrapper);
      await flushPromises();

      await pick(wrapper, 1, 1);
      await pick(wrapper, 1, 1);
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      handlers.onPixels([{ pos: 1, colorId: 9 }]);
      handlers.onState?.('reconnecting');
      await flushPromises();

      expect(placePixel).not.toHaveBeenCalled();
      const view = wrapper.getComponent(CanvasView);
      expect(view.props('blooms')).toEqual([]);
      // The past is shown: it does not dim while the live updates are away
      expect(view.props('paused')).toBe(false);
      expect(wrapper.getComponent(TopLights).props('lights')).toEqual([]);
      expect(wrapper.getComponent(ActivityTicker).findAll('li')).toHaveLength(0);
      wrapper.unmount();
    });

    it('goes back to the live canvas with its button or Escape', async () => {
      const wrapper = await page(admin);
      await openHistory(wrapper);
      await flushPromises();
      await wrapper.getComponent(HistoryDock).get('button.back').trigger('click');
      expect(wrapper.findComponent(HistoryDock).exists()).toBe(false);
      expect(wrapper.getComponent(PaletteDock).isVisible()).toBe(true);
      expect(wrapper.getComponent(CanvasView).props('history')).toBe(false);

      await openHistory(wrapper);
      await flushPromises();
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      await flushPromises();
      expect(wrapper.findComponent(HistoryDock).exists()).toBe(false);
      wrapper.unmount();
    });

    it('reads only what is new when it is opened again', async () => {
      const wrapper = await page(admin);
      await openHistory(wrapper);
      await flushPromises();
      await wrapper.getComponent(HistoryDock).get('button.back').trigger('click');

      vi.mocked(getHistory).mockResolvedValue({
        ...history,
        positions: [],
        colorIds: [],
        timeDeltas: [],
      });
      await openHistory(wrapper);
      await flushPromises();
      expect(getHistory).toHaveBeenLastCalledWith({ eventId: 2, timestamp: 2_000 });
      wrapper.unmount();
    });

    it('says the session is gone when the history answers 401', async () => {
      vi.mocked(getHistory).mockRejectedValue(new SignedOutError());
      const wrapper = await page(admin);
      await openHistory(wrapper);
      await flushPromises();
      expect(wrapper.emitted('signedOut')).toHaveLength(1);
      wrapper.unmount();
    });
  });
});
