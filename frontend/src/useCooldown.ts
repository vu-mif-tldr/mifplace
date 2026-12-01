import { computed, onScopeDispose, ref, shallowRef } from 'vue';
import type { CooldownState } from '@mifplace/shared';

// One run of the progress bar under the canvas: it fills from `fromPercent` to 100% in
// `durationMs`, as a CSS animation, so it moves smoothly without a timer. A new id restarts it.
export interface CooldownRun {
  id: number;
  fromPercent: number;
  durationMs: number;
}

// The countdown to the next pixel (FR-10, MP-41). The server says how long is left
// (retryAfterMs, from the moment of its answer); the page counts it down on a monotonic clock
// (performance.now()), so a wrong clock on the computer does not matter. The deadline is kept,
// not the remaining time, so a late timer or a tab in the background does not make it drift:
// every tick works the remaining time out again.
//
// apply() takes a state from the server, started() is a placed pixel whose state is not known
// yet (the last known length then), refused() is a 429 cooldown with its wait. refresh() asks
// the server; an answer that comes after a newer change is dropped.
export function useCooldown(now: () => number = () => window.performance.now()) {
  // The length of the cooldown for this user as last heard; null until the server says
  let lengthMs: number | null = null;
  // When the next pixel may be placed, on the clock of now(); null: now
  let deadline: number | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  // Goes up with every change and every question to the server, so an old answer is dropped
  let generation = 0;

  // Milliseconds left, updated whenever the whole seconds left change; 0: a pixel may be placed
  const remainingMs = ref(0);
  const waiting = computed(() => remainingMs.value > 0);
  const run = shallowRef<CooldownRun | null>(null);

  // Works out the time left and waits until the next whole second of it
  function tick() {
    clearTimeout(timer);
    timer = undefined;
    const left = deadline === null ? 0 : Math.max(0, Math.ceil(deadline - now()));
    remainingMs.value = left;
    if (left === 0) {
      deadline = null;
      run.value = null;
      return;
    }
    timer = setTimeout(tick, left % 1000 || 1000);
  }

  // Counts down from waitMs, from now
  function count(waitMs: number) {
    generation++;
    if (waitMs <= 0 || !lengthMs) {
      deadline = null;
      tick();
      return;
    }
    deadline = now() + waitMs;
    const passed = Math.min(1, Math.max(0, 1 - waitMs / lengthMs));
    run.value = { id: (run.value?.id ?? 0) + 1, fromPercent: passed * 100, durationMs: waitMs };
    tick();
  }

  // A state from the server: GET /api/cooldown, or the answer to a pixel
  function apply(state: Pick<CooldownState, 'cooldownMs' | 'retryAfterMs'>) {
    lengthMs = state.cooldownMs;
    count(state.retryAfterMs);
  }

  // The pixel was placed: a whole cooldown of the last known length starts. 0 or unknown: no
  // countdown, the next refresh() tells.
  function started() {
    count(lengthMs ?? 0);
  }

  // The server refused the pixel for the cooldown: wait what it says
  function refused(retryAfterMs: number) {
    lengthMs = Math.max(lengthMs ?? 0, retryAfterMs);
    count(retryAfterMs);
  }

  // Asks the server and applies its answer, unless something newer came in meanwhile. Errors
  // go to the caller; the countdown stays as it was.
  async function refresh(load: () => Promise<CooldownState>) {
    const mine = ++generation;
    const state = await load();
    if (mine === generation) apply(state);
  }

  // Works the time left out again now, for when timers may have slept (a tab in the background)
  function sync() {
    tick();
  }

  onScopeDispose(() => clearTimeout(timer));

  return { remainingMs, waiting, run, apply, started, refused, refresh, sync };
}
