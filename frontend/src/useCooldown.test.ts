import { effectScope } from 'vue';
import type { CooldownState } from '@mifplace/shared';
import { useCooldown } from './useCooldown';

// The clock of the countdown is the fake Date: it moves together with the fake timers, and
// alone with sleep(), as when the timers of a background tab do not run
const advance = (ms: number) => vi.advanceTimersByTime(ms);
const sleep = (ms: number) => vi.setSystemTime(Date.now() + ms);

const state = (cooldownMs: number, retryAfterMs: number): CooldownState => ({
  cooldownMs,
  retryAfterMs,
  nextPlacementAt: retryAfterMs > 0 ? 1_760_000_000_000 + retryAfterMs : null,
});

function countdown() {
  const scope = effectScope();
  const result = scope.run(() => useCooldown(() => Date.now()))!;
  return { ...result, stop: () => scope.stop() };
}

describe('useCooldown', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  it('counts down from the wait the server gives and ends at 0', () => {
    const cooldown = countdown();
    cooldown.apply(state(60_000, 45_300));
    expect(cooldown.waiting.value).toBe(true);
    expect(cooldown.remainingMs.value).toBe(45_300);
    // The bar starts where the cooldown is: 14.7 s of 60 s have passed
    expect(cooldown.run.value).toMatchObject({ durationMs: 45_300 });
    expect(cooldown.run.value!.fromPercent).toBeCloseTo(24.5);

    // The next tick comes when the whole seconds left change
    advance(300);
    expect(cooldown.remainingMs.value).toBe(45_000);
    advance(44_999);
    // The last second still shows until it is over
    expect(cooldown.remainingMs.value).toBe(1000);
    advance(1);
    expect(cooldown.remainingMs.value).toBe(0);
    expect(cooldown.waiting.value).toBe(false);
    expect(cooldown.run.value).toBeNull();
    // Nothing left to tick
    expect(vi.getTimerCount()).toBe(0);
    cooldown.stop();
  });

  it('takes the time left from the clock, so a late timer does not drift', () => {
    const cooldown = countdown();
    cooldown.apply(state(60_000, 10_000));
    // The timers slept (a tab in the background) while the clock went on
    sleep(7_400);
    cooldown.sync();
    expect(cooldown.remainingMs.value).toBe(2_600);
    // Asleep past the end: over at once
    sleep(5_000);
    cooldown.sync();
    expect(cooldown.waiting.value).toBe(false);
    cooldown.stop();
  });

  it('has no countdown for an administrator or when the cooldown is off', () => {
    const cooldown = countdown();
    cooldown.apply(state(0, 0));
    cooldown.started();
    expect(cooldown.waiting.value).toBe(false);
    expect(cooldown.run.value).toBeNull();
    cooldown.stop();
  });

  it('starts a whole cooldown of the last known length after a pixel', () => {
    const cooldown = countdown();
    // Not known yet: nothing until the server tells
    cooldown.started();
    expect(cooldown.waiting.value).toBe(false);

    cooldown.apply(state(30_000, 0));
    expect(cooldown.waiting.value).toBe(false);
    cooldown.started();
    expect(cooldown.remainingMs.value).toBe(30_000);
    expect(cooldown.run.value).toMatchObject({ fromPercent: 0, durationMs: 30_000 });
    cooldown.stop();
  });

  it('waits what a refusal says, also before the length is known', () => {
    const cooldown = countdown();
    cooldown.refused(20_000);
    expect(cooldown.remainingMs.value).toBe(20_000);
    expect(cooldown.run.value).toMatchObject({ fromPercent: 0 });
    cooldown.stop();
  });

  it('takes a new length from the server: shorter frees at once', () => {
    const cooldown = countdown();
    cooldown.apply(state(60_000, 50_000));
    cooldown.apply(state(10_000, 0));
    expect(cooldown.waiting.value).toBe(false);
    cooldown.stop();
  });

  it('restarts the bar with every new state', () => {
    const cooldown = countdown();
    cooldown.apply(state(60_000, 30_000));
    const first = cooldown.run.value!.id;
    cooldown.apply(state(60_000, 29_000));
    expect(cooldown.run.value!.id).not.toBe(first);
    expect(cooldown.run.value!.fromPercent).toBeCloseTo(51.67, 1);
    cooldown.stop();
  });

  it('applies the answer of the server, unless something newer came in meanwhile', async () => {
    const cooldown = countdown();
    let answer: (state: CooldownState) => void = () => {};
    const load = () => new Promise<CooldownState>((resolve) => (answer = resolve));

    // Asked when the page opened; a pixel is placed before the answer comes
    const opening = cooldown.refresh(load);
    const first = answer;
    cooldown.apply(state(60_000, 60_000));
    first(state(60_000, 0));
    await opening;
    expect(cooldown.remainingMs.value).toBe(60_000);

    // Asked twice: only the last question counts
    const older = cooldown.refresh(load);
    const olderAnswer = answer;
    const newer = cooldown.refresh(load);
    answer(state(60_000, 40_000));
    await newer;
    olderAnswer(state(60_000, 59_000));
    await older;
    expect(cooldown.remainingMs.value).toBe(40_000);
    cooldown.stop();
  });

  it('leaves the countdown as it was when the server cannot be asked', async () => {
    const cooldown = countdown();
    cooldown.apply(state(60_000, 30_000));
    await expect(cooldown.refresh(() => Promise.reject(new Error('offline')))).rejects.toThrow();
    expect(cooldown.remainingMs.value).toBe(30_000);
    cooldown.stop();
  });

  it('stops ticking when its scope ends', () => {
    const cooldown = countdown();
    cooldown.apply(state(60_000, 30_000));
    expect(vi.getTimerCount()).toBe(1);
    cooldown.stop();
    expect(vi.getTimerCount()).toBe(0);
  });
});
