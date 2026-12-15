<script setup lang="ts">
import { onMounted, onUnmounted, ref, shallowRef } from 'vue';
import { Show, UserButton } from '@clerk/vue';
import { PRIVACY_PATH, TERMS_PATH } from '@mifplace/shared';
import type { LiveState } from '../live';
import type { Hole } from '../strip';
import { legalTexts } from '../texts';
import BrandMark from './BrandMark.vue';
import LiveStatus from './LiveStatus.vue';
import PixelStrip from './PixelStrip.vue';

// The bar over the canvas, standing on the strip of pixels (PixelStrip), which sets its
// height: the sign and the name of the site on the left; on the right how many pages are open,
// with a green light while the live connection is up, and the Clerk account menu (with links
// to the rules and the privacy policy, FR-26). While the
// connection is not up, its state in words instead. The pixels keep out of the way of both
// sides: their boxes are measured and given to the strip as holes.
defineProps<{
  // null while there is no connection yet (loading, or loading failed)
  liveState: LiveState | null;
  // null while not connected: an old count would be wrong
  online: number | null;
}>();

const barEl = ref<HTMLElement | null>(null);
const startEl = ref<HTMLElement | null>(null);
const endEl = ref<HTMLElement | null>(null);
const holes = shallowRef<Hole[]>([]);
type Box = ReturnType<HTMLElement['getBoundingClientRect']>;

// The boxes of both sides, px from the top left corner of the bar (and so of the strip), each
// reaching out to its edge of the bar: no lone pixels in the margin beside the sign or the
// account menu. An empty side (no count and no account menu yet) is no hole.
function measure() {
  const bar = barEl.value?.getBoundingClientRect();
  if (!bar) return;
  const sides = [
    { el: startEl.value, toEdge: (box: Box) => ({ left: 0, right: box.right - bar.left }) },
    {
      el: endEl.value,
      toEdge: (box: Box) => ({ left: box.left - bar.left, right: bar.width }),
    },
  ];
  holes.value = sides.flatMap(({ el, toEdge }) => {
    const box = el?.getBoundingClientRect();
    return box && box.width > 0 && box.height > 0
      ? [{ ...toEdge(box), top: box.top - bar.top, bottom: box.bottom - bar.top }]
      : [];
  });
}

// The bar changes with the window; a side changes with its content (the count grows, the
// account menu arrives, the state of the connection comes in words)
let observer: InstanceType<typeof window.ResizeObserver> | null = null;
onMounted(() => {
  if (typeof window.ResizeObserver === 'undefined') return;
  observer = new window.ResizeObserver(measure);
  for (const el of [barEl.value, startEl.value, endEl.value]) if (el) observer.observe(el);
});
onUnmounted(() => observer?.disconnect());
</script>

<template>
  <header ref="barEl" class="top-bar">
    <PixelStrip :holes="holes" />
    <div class="items">
      <span ref="startEl" class="start">
        <BrandMark />
      </span>
      <span ref="endEl" class="end">
        <LiveStatus v-if="liveState && liveState !== 'connected'" :state="liveState" />
        <span v-if="online !== null" class="online">
          <span class="light"></span>
          <!-- A person, head and shoulders -->
          <svg viewBox="0 0 16 16" fill="currentColor">
            <circle cx="8" cy="5" r="3" />
            <path d="M2 14.5c0-3.2 2.7-5.3 6-5.3s6 2.1 6 5.3z" />
          </svg>
          {{ online }}
        </span>
        <Show when="signed-in">
          <UserButton>
            <UserButton.MenuItems>
              <UserButton.Link :label="legalTexts.terms" :href="TERMS_PATH">
                <template #labelIcon>
                  <!-- A page with lines -->
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 16 16"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.3"
                    stroke-linejoin="round"
                  >
                    <path d="M4 1.5h5.5L12.5 4.5v10h-8.5z M6.5 7.5h4 M6.5 10h4 M6.5 12.5h2.5" />
                  </svg>
                </template>
              </UserButton.Link>
              <UserButton.Link :label="legalTexts.privacy" :href="PRIVACY_PATH">
                <template #labelIcon>
                  <!-- A padlock -->
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 16 16"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.3"
                    stroke-linejoin="round"
                  >
                    <rect x="3" y="7" width="10" height="7.5" rx="1.5" />
                    <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
                  </svg>
                </template>
              </UserButton.Link>
            </UserButton.MenuItems>
          </UserButton>
        </Show>
      </span>
    </div>
  </header>
</template>

<style scoped>
.top-bar {
  display: grid;
  /* As a grid item of the page it must not grow wider than the page to fit its content */
  min-width: 0;
}

/* The strip and the things on it share one cell: the strip sets the height, the things stand
   at its bottom (in the middle of the three rows of a desktop; under a free top row on a phone,
   layout.ts) */
.top-bar > * {
  grid-area: 1 / 1;
}

.items {
  display: flex;
  align-items: center;
  align-self: end;
  justify-content: space-between;
  gap: 10px;
  min-width: 0;
  padding: 0 28px 13px;
}

.start,
.end {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

/* Nothing in the bar is squeezed or wraps: on a phone the long "reconnecting" text is cut
   short instead (LiveStatus), so the account control stays in view. */
.start,
.end > * {
  flex: none;
}

.end > .live-status {
  flex: 0 1 auto;
}

/* Live, like the ticker */
.online {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 36px;
  padding: 0 14px;
  border-radius: 999px;
  background: rgb(255 255 255 / 12%);
  font-family: var(--font-live);
  font-size: 15px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.online svg {
  width: 15px;
  height: 15px;
}

/* Connected: a green light that breathes */
.light {
  width: 8px;
  height: 8px;
  margin-right: 4px;
  border-radius: 50%;
  background: var(--ok);
  animation: pulse 2.2s ease-in-out infinite;
}

@keyframes pulse {
  0%,
  100% {
    box-shadow: 0 0 0 0 rgb(126 237 86 / 55%);
  }

  50% {
    box-shadow: 0 0 0 5px rgb(126 237 86 / 0%);
  }
}

/* The four smaller rows of a phone or a short window (stripCell in layout.ts) */
@media (max-height: 819px) {
  .items {
    padding-bottom: 6px;
  }
}

@media (max-width: 720px) {
  .items,
  .start,
  .end {
    gap: 8px;
  }

  .items {
    padding: 0 16px 6px;
  }

  /* A smaller sign and name, so the count and account control fit next to them down to a 320px
     phone: there a three-digit count leaves 14px between the name and the count (MP-158) */
  .start .brand {
    font-size: 26px;
  }
}

/* The side layout (layout.ts, SIDE_LAYOUT_QUERY): a low bar on a strip of small pixels, so the
   canvas keeps the height. Everything stays, only smaller. */
@media (orientation: landscape) and (max-height: 500px) {
  .items,
  .start,
  .end {
    gap: 8px;
  }

  .items {
    padding: 0 16px 5px;
  }

  .start .brand {
    font-size: 22px;
  }

  .online {
    height: 30px;
    padding: 0 12px;
    font-size: 14px;
  }
}
</style>
