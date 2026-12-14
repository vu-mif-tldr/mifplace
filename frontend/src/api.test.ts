import {
  CooldownError,
  HistoryChangedError,
  LockedError,
  PLACE_PIXEL_RETRY_DELAYS_MS,
  SignedOutError,
  getCanvas,
  getCanvasSize,
  getCooldown,
  getEvents,
  getHistory,
  getPalette,
  placePixel,
} from './api';
import { PlacePixelRequestSchema } from '@mifplace/shared';

describe('api', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('throws SignedOutError when the server says there is no session', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 401 });
    await expect(getPalette()).rejects.toBeInstanceOf(SignedOutError);
    await expect(getCanvasSize()).rejects.toBeInstanceOf(SignedOutError);
    await expect(getCanvas()).rejects.toBeInstanceOf(SignedOutError);
    await expect(placePixel(0, 0)).rejects.toBeInstanceOf(SignedOutError);
    // Any other failure is not about the session
    fetchMock.mockResolvedValue({ ok: false, status: 403 });
    await expect(placePixel(0, 0)).rejects.not.toBeInstanceOf(SignedOutError);
  });

  describe('getPalette', () => {
    const palette = [
      { id: 0, color: '#000000' },
      { id: 5, color: '#FFFFFF' },
    ];

    it('returns the palette from GET /api/palette', async () => {
      fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => palette });

      await expect(getPalette()).resolves.toEqual(palette);
      expect(fetchMock).toHaveBeenCalledWith('/api/palette');
    });

    it('throws when the server answers with an error', async () => {
      fetchMock.mockResolvedValue({ ok: false, status: 500 });

      await expect(getPalette()).rejects.toThrow('Could not load the palette');
    });

    it.each([
      ['not a list', { id: 0, color: '#000000' }],
      ['an empty list', []],
      ['a plain list of colors', ['#000000']],
      ['a negative id', [{ id: -1, color: '#000000' }]],
      ['a non-integer id', [{ id: 1.5, color: '#000000' }]],
      [
        'a duplicate id',
        [
          { id: 1, color: '#000000' },
          { id: 1, color: '#ffffff' },
        ],
      ],
      ['a color that is not #rrggbb', [{ id: 0, color: 'red' }]],
    ])('rejects a palette with %s', async (_case, body) => {
      fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => body });

      await expect(getPalette()).rejects.toThrow('The palette from the server is invalid');
    });
  });

  describe('getCanvasSize', () => {
    it('returns the size from GET /api/canvas/size', async () => {
      const size = { width: 128, height: 128 };
      fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => size });

      await expect(getCanvasSize()).resolves.toEqual(size);
      expect(fetchMock).toHaveBeenCalledWith('/api/canvas/size');
    });

    it('throws when the server answers with an error', async () => {
      fetchMock.mockResolvedValue({ ok: false, status: 500 });

      await expect(getCanvasSize()).rejects.toThrow();
    });

    it.each([
      ['a zero width', { width: 0, height: 128 }],
      ['a missing height', { width: 128 }],
      ['a string', '128x128'],
    ])('rejects a size with %s', async (_case, body) => {
      fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => body });

      await expect(getCanvasSize()).rejects.toThrow('The canvas size from the server is invalid');
    });
  });

  describe('getEvents', () => {
    const after = { eventId: 102, timestamp: 1760000000000 };

    it('asks GET /api/events with the checkpoint and returns the message', async () => {
      const message = { type: 'pixels', pixels: [[103, 4, 12]], eventId: 103, timestamp: 1 };
      fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => message });

      await expect(getEvents(after)).resolves.toEqual(message);
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/events?afterEventId=102&afterTimestamp=1760000000000'
      );
    });

    it('returns a reset', async () => {
      fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => ({ type: 'reset' }) });
      await expect(getEvents(after)).resolves.toEqual({ type: 'reset' });
    });

    it('throws SignedOutError for 401 and an Error for anything else wrong', async () => {
      fetchMock.mockResolvedValue({ ok: false, status: 401 });
      await expect(getEvents(after)).rejects.toBeInstanceOf(SignedOutError);
      fetchMock.mockResolvedValue({ ok: false, status: 429 });
      await expect(getEvents(after)).rejects.not.toBeInstanceOf(SignedOutError);
      fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => ({ type: 'what' }) });
      await expect(getEvents(after)).rejects.toThrow('The live updates are invalid');
    });
  });

  describe('getHistory', () => {
    const after = { eventId: 2, timestamp: 1500 };
    const historyPage = {
      positions: [7],
      colorIds: [5],
      timeDeltas: [-100],
      eventId: 3,
      timestamp: 1400,
      lastEventId: 3,
    };

    it('asks GET /api/history with the checkpoint and returns the page', async () => {
      fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => historyPage });
      await expect(getHistory(after)).resolves.toEqual(historyPage);
      expect(fetchMock).toHaveBeenCalledWith('/api/history?afterEventId=2&afterTimestamp=1500');
    });

    it('throws HistoryChangedError for 409, SignedOutError for 401, an Error for the rest', async () => {
      fetchMock.mockResolvedValue({ ok: false, status: 409, json: async () => ({}) });
      await expect(getHistory(after)).rejects.toBeInstanceOf(HistoryChangedError);
      fetchMock.mockResolvedValue({ ok: false, status: 401 });
      await expect(getHistory(after)).rejects.toBeInstanceOf(SignedOutError);
      fetchMock.mockResolvedValue({ ok: false, status: 429 });
      await expect(getHistory(after)).rejects.toThrow('Could not load the history');
      // Columns of different lengths
      fetchMock.mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ ...historyPage, colorIds: [] }),
      });
      await expect(getHistory(after)).rejects.toThrow('The history from the server is invalid');
    });
  });

  describe('getCanvas', () => {
    it('returns the canvas from GET /api/canvas', async () => {
      const state = { pixels: [5, 12, -1, -2, 5, -3], eventId: 102, timestamp: 1760000000000 };
      fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => state });

      await expect(getCanvas()).resolves.toEqual(state);
      expect(fetchMock).toHaveBeenCalledWith('/api/canvas');
    });

    it('throws when the server answers with an error', async () => {
      fetchMock.mockResolvedValue({ ok: false, status: 500 });

      await expect(getCanvas()).rejects.toThrow();
    });

    it.each([
      ['no pixels list', { eventId: 0, timestamp: 0 }],
      ['no checkpoint', { pixels: [5, -1] }],
      ['the old [position, colorId] pairs', { pixels: [[130, 5]], eventId: 0, timestamp: 0 }],
      ['a negative eventId', { pixels: [5], eventId: -1, timestamp: 0 }],
    ])('rejects a canvas with %s', async (_case, body) => {
      fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => body });

      await expect(getCanvas()).rejects.toThrow('The canvas from the server is invalid');
    });
  });

  describe('getCooldown', () => {
    it('returns the cooldown state from GET /api/cooldown', async () => {
      const state = { cooldownMs: 60_000, nextPlacementAt: 1760000060000, retryAfterMs: 44_500 };
      fetchMock.mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ success: true, ...state }),
      });

      await expect(getCooldown()).resolves.toEqual(state);
      expect(fetchMock).toHaveBeenCalledWith('/api/cooldown');
    });

    it('throws SignedOutError without a session and an Error on other failures', async () => {
      fetchMock.mockResolvedValue({ ok: false, status: 401 });
      await expect(getCooldown()).rejects.toBeInstanceOf(SignedOutError);
      fetchMock.mockResolvedValue({ ok: false, status: 500 });
      await expect(getCooldown()).rejects.not.toBeInstanceOf(SignedOutError);
    });

    it('rejects a state without the wait', async () => {
      fetchMock.mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ success: true, cooldownMs: 60_000, nextPlacementAt: null }),
      });

      await expect(getCooldown()).rejects.toThrow('The cooldown from the server is invalid');
    });
  });

  describe('placePixel', () => {
    const placed = {
      success: true,
      eventId: 7,
      cooldownMs: 60_000,
      nextPlacementAt: 1_000_060_000,
      retryAfterMs: 60_000,
    };
    const created = () => ({ ok: true, status: 201, json: async () => placed });
    const failed = (status: number) => ({
      ok: false,
      status,
      json: async () => ({ success: false, error: 'x' }),
    });
    const sentBodies = () =>
      fetchMock.mock.calls.map(([, init]) => JSON.parse((init as RequestInit).body as string));

    afterEach(() => {
      vi.useRealTimers();
    });

    it('posts the position, the palette color id and a request id, and returns the answer', async () => {
      fetchMock.mockResolvedValue(created());

      await expect(placePixel(6, 5)).resolves.toEqual(placed);

      expect(fetchMock).toHaveBeenCalledOnce();
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe('/api/pixels');
      expect(init.method).toBe('POST');
      expect(init.headers).toEqual({ 'Content-Type': 'application/json' });
      const body = JSON.parse(init.body);
      expect(body).toEqual({ pos: 6, colorIndex: 5, requestId: expect.any(String) });
      expect(PlacePixelRequestSchema.safeParse(body).success).toBe(true);
    });

    it('gives every placement its own request id', async () => {
      fetchMock.mockResolvedValue(created());
      await placePixel(1, 1);
      await placePixel(1, 1);
      const [first, second] = sentBodies();
      expect(first.requestId).not.toBe(second.requestId);
    });

    it('makes a valid request id without crypto.randomUUID (plain HTTP on a LAN address)', async () => {
      vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) });
      fetchMock.mockResolvedValue(created());
      await placePixel(1, 1);
      expect(PlacePixelRequestSchema.safeParse(sentBodies()[0]).success).toBe(true);
    });

    it('throws when the server rejects the pixel', async () => {
      fetchMock.mockResolvedValue({ ok: false, status: 400 });

      await expect(placePixel(0, 0)).rejects.toThrow();
    });

    it('throws when the answer to the pixel is not what the API says', async () => {
      fetchMock.mockResolvedValue({ ok: true, status: 201, json: async () => ({ success: true }) });

      await expect(placePixel(0, 0)).rejects.toThrow('The answer to the pixel is invalid');
    });

    it('throws CooldownError with the wait and the whole cooldown when it runs', async () => {
      fetchMock.mockResolvedValue({
        ok: false,
        status: 429,
        json: async () => ({
          success: false,
          code: 'cooldown',
          error: 'Wait 45 s before placing another pixel.',
          cooldownMs: 60_000,
          nextPlacementAt: 1_000_060_000,
          retryAfterMs: 44_500,
        }),
      });

      const error = await placePixel(0, 0).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(CooldownError);
      expect((error as CooldownError).retryAfterMs).toBe(44_500);
      expect((error as CooldownError).state).toEqual({
        cooldownMs: 60_000,
        nextPlacementAt: 1_000_060_000,
        retryAfterMs: 44_500,
      });
      expect(fetchMock).toHaveBeenCalledOnce();
    });

    it('throws LockedError with the area for a locked area, and does not retry', async () => {
      fetchMock.mockResolvedValue({
        ok: false,
        status: 423,
        json: async () => ({
          success: false,
          code: 'locked',
          error: 'An administrator locked this area: pixels cannot be placed here for now.',
          area: { x0: 2, y0: 2, x1: 4, y1: 3 },
        }),
      });

      const error = await placePixel(0, 0).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(LockedError);
      expect((error as LockedError).area).toEqual({ x0: 2, y0: 2, x1: 4, y1: 3 });
      expect(fetchMock).toHaveBeenCalledOnce();
    });

    it('treats a 423 without the locked body (a proxy page, say) as a plain failure', async () => {
      fetchMock.mockResolvedValue({
        ok: false,
        status: 423,
        json: async () => ({ success: false, error: 'Locked' }),
      });

      const error = await placePixel(0, 0).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(Error);
      expect(error).not.toBeInstanceOf(LockedError);
      expect((error as Error).message).toBe('Could not place the pixel');
      expect(fetchMock).toHaveBeenCalledOnce();
    });

    it('treats the per-IP 429, which has no code, as a plain failure', async () => {
      fetchMock.mockResolvedValue({
        ok: false,
        status: 429,
        json: async () => ({ success: false, error: 'Too many pixel submissions' }),
      });

      const error = await placePixel(0, 0).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(Error);
      expect(error).not.toBeInstanceOf(CooldownError);
    });

    it('retries with the same request id when no answer comes, and returns the answer', async () => {
      vi.useFakeTimers();
      fetchMock
        .mockRejectedValueOnce(new TypeError('Failed to fetch'))
        .mockResolvedValueOnce(failed(503))
        .mockResolvedValueOnce(created());

      const result = placePixel(3, 4);
      await vi.runAllTimersAsync();

      await expect(result).resolves.toEqual(placed);
      expect(fetchMock).toHaveBeenCalledTimes(3);
      const [first, ...retries] = sentBodies();
      expect(first).toEqual({ pos: 3, colorIndex: 4, requestId: expect.any(String) });
      for (const retry of retries) expect(retry).toEqual(first);
    });

    it('waits before each retry', async () => {
      vi.useFakeTimers();
      fetchMock.mockResolvedValueOnce(failed(500)).mockResolvedValueOnce(created());

      const result = placePixel(0, 0);
      await vi.advanceTimersByTimeAsync(PLACE_PIXEL_RETRY_DELAYS_MS[0]! - 1);
      expect(fetchMock).toHaveBeenCalledOnce();
      await vi.advanceTimersByTimeAsync(1);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      await expect(result).resolves.toEqual(placed);
    });

    it('gives up after the last retry with the network error or the server error', async () => {
      vi.useFakeTimers();
      fetchMock.mockRejectedValue(new Error('network down'));
      const offline = placePixel(0, 0).catch((e: unknown) => e);
      await vi.runAllTimersAsync();
      expect(await offline).toEqual(new Error('network down'));
      expect(fetchMock).toHaveBeenCalledTimes(PLACE_PIXEL_RETRY_DELAYS_MS.length + 1);

      fetchMock.mockReset();
      fetchMock.mockResolvedValue(failed(502));
      const down = placePixel(0, 0).catch((e: unknown) => e);
      await vi.runAllTimersAsync();
      expect(await down).toEqual(new Error('Could not place the pixel'));
      expect(fetchMock).toHaveBeenCalledTimes(PLACE_PIXEL_RETRY_DELAYS_MS.length + 1);
    });

    it.each([400, 401, 403, 413, 422, 429])('does not retry a %i', async (status) => {
      fetchMock.mockResolvedValue(failed(status));
      await expect(placePixel(0, 0)).rejects.toThrow();
      expect(fetchMock).toHaveBeenCalledOnce();
    });
  });
});
