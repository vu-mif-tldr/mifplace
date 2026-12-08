import { describe, expect, it } from 'vitest';
import {
  CanvasSizeSchema,
  CanvasStateSchema,
  CooldownErrorResponseSchema,
  CooldownResponseSchema,
  ErrorResponseSchema,
  LiveMessageSchema,
  PaletteSchema,
  PixelsMessageSchema,
  PlacePixelRequestSchema,
  zodErrorMessage,
} from './api.js';

describe('PaletteSchema', () => {
  it('accepts a palette with unique ids and #rrggbb colors', () => {
    const palette = [
      { id: 0, color: '#000000' },
      { id: 5, color: '#FFFFFF' },
    ];
    expect(PaletteSchema.parse(palette)).toEqual(palette);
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
  ])('rejects a palette with %s', (_case, data) => {
    expect(PaletteSchema.safeParse(data).success).toBe(false);
  });
});

describe('CanvasSizeSchema', () => {
  it('accepts positive integers only', () => {
    expect(CanvasSizeSchema.safeParse({ width: 128, height: 64 }).success).toBe(true);
    expect(CanvasSizeSchema.safeParse({ width: 0, height: 64 }).success).toBe(false);
    expect(CanvasSizeSchema.safeParse({ width: 1.5, height: 64 }).success).toBe(false);
    expect(CanvasSizeSchema.safeParse({ width: 128 }).success).toBe(false);
  });
});

describe('CanvasStateSchema', () => {
  const snapshot = { pixels: [5, 12, -1, -2, 5, -3], eventId: 102, timestamp: 1760000000000 };

  it('accepts a flat array of color ids with its checkpoint, negative is unpainted', () => {
    expect(CanvasStateSchema.safeParse(snapshot).success).toBe(true);
    expect(CanvasStateSchema.safeParse({ pixels: [], eventId: 0, timestamp: 0 }).success).toBe(
      true
    );
  });

  it('rejects a snapshot without a checkpoint or with something else than color ids', () => {
    expect(CanvasStateSchema.safeParse({ pixels: [5] }).success).toBe(false);
    expect(CanvasStateSchema.safeParse({ ...snapshot, eventId: -1 }).success).toBe(false);
    expect(CanvasStateSchema.safeParse({ ...snapshot, timestamp: 1.5 }).success).toBe(false);
    expect(CanvasStateSchema.safeParse({ ...snapshot, pixels: [[5, 2]] }).success).toBe(false);
    expect(CanvasStateSchema.safeParse({ ...snapshot, pixels: [0.5] }).success).toBe(false);
    expect(CanvasStateSchema.safeParse({}).success).toBe(false);
  });
});

describe('PlacePixelRequestSchema', () => {
  it('takes an optional request id of 16 to 64 safe characters', () => {
    const parse = (requestId: unknown) =>
      PlacePixelRequestSchema.safeParse({ pos: 1, colorIndex: 2, requestId }).success;
    expect(PlacePixelRequestSchema.safeParse({ pos: 1, colorIndex: 2 }).success).toBe(true);
    expect(parse('3b241101-e2bb-4255-8caf-4136c566a962')).toBe(true);
    expect(parse('a'.repeat(16))).toBe(true);
    expect(parse('A_-9'.repeat(16))).toBe(true);
    expect(parse('a'.repeat(15))).toBe(false);
    expect(parse('a'.repeat(65))).toBe(false);
    expect(parse('a b c d e f g h i j')).toBe(false);
    expect(parse(1234567890123456)).toBe(false);
    expect(parse(null)).toBe(false);
  });
});

describe('zodErrorMessage', () => {
  it('puts every failed field on one line with its path', () => {
    const result = PlacePixelRequestSchema.safeParse({ pos: 'a' });
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(zodErrorMessage(result.error)).toMatch(/^pos: .+; colorIndex: .+$/);
  });

  it('has no path prefix for a problem with the whole value', () => {
    const result = PlacePixelRequestSchema.safeParse(undefined);
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(zodErrorMessage(result.error)).not.toMatch(/^: /);
  });
});

describe('LiveMessageSchema', () => {
  it('accepts a pixels message as docs/api.md shows it', () => {
    const message = {
      type: 'pixels',
      pixels: [
        [103, 4, 12],
        [104, 5, 5],
      ],
      eventId: 104,
      timestamp: 1760000000100,
    };
    expect(LiveMessageSchema.parse(message)).toEqual(message);
    expect(PixelsMessageSchema.safeParse({ ...message, pixels: [] }).success).toBe(true);
  });

  it('accepts a reset message', () => {
    expect(LiveMessageSchema.parse({ type: 'reset' })).toEqual({ type: 'reset' });
  });

  it('accepts an online message', () => {
    expect(LiveMessageSchema.parse({ type: 'online', count: 7 })).toEqual({
      type: 'online',
      count: 7,
    });
  });

  it.each([
    ['an unknown type', { type: 'hb' }],
    ['no type', { pixels: [], eventId: 1, timestamp: 1 }],
    ['an entry with two numbers', { type: 'pixels', pixels: [[1, 2]], eventId: 1, timestamp: 1 }],
    ['a negative position', { type: 'pixels', pixels: [[1, -2, 3]], eventId: 1, timestamp: 1 }],
    ['a fractional id', { type: 'pixels', pixels: [[1.5, 2, 3]], eventId: 1, timestamp: 1 }],
    ['no checkpoint', { type: 'pixels', pixels: [[1, 2, 3]] }],
    ['a string instead of an object', '{"type":"reset"}'],
    ['a negative online count', { type: 'online', count: -1 }],
    ['an online message without a count', { type: 'online' }],
  ])('rejects %s', (_case, data) => {
    expect(LiveMessageSchema.safeParse(data).success).toBe(false);
  });
});

describe('the cooldown answers', () => {
  it('accept a running and a finished cooldown', () => {
    const running = { cooldownMs: 60_000, nextPlacementAt: 1_000_060_000, retryAfterMs: 59_000 };
    expect(CooldownResponseSchema.parse({ success: true, ...running })).toBeTruthy();
    const free = { success: true, cooldownMs: 0, nextPlacementAt: null, retryAfterMs: 0 };
    expect(CooldownResponseSchema.parse(free)).toEqual(free);
  });

  it('tell the cooldown 429 from the rate limit 429 by the code', () => {
    const cooldown = {
      success: false,
      code: 'cooldown',
      error: 'Wait 59 s before placing another pixel.',
      cooldownMs: 60_000,
      nextPlacementAt: 1_000_060_000,
      retryAfterMs: 59_000,
    };
    expect(CooldownErrorResponseSchema.parse(cooldown)).toEqual(cooldown);
    const rateLimit = { success: false, error: 'Too many pixel submissions' };
    expect(ErrorResponseSchema.safeParse(rateLimit).success).toBe(true);
    expect(CooldownErrorResponseSchema.safeParse(rateLimit).success).toBe(false);
    // A rejection always says when
    expect(
      CooldownErrorResponseSchema.safeParse({ ...cooldown, nextPlacementAt: null }).success
    ).toBe(false);
    expect(CooldownErrorResponseSchema.safeParse({ ...cooldown, retryAfterMs: 0 }).success).toBe(
      false
    );
  });
});
