<script lang="ts">
// How long a message stays, ms
export const NOTICE_MS = 6000;
</script>

<script setup lang="ts">
import { onUnmounted, ref, watch } from 'vue';

// A short message over the bottom edge of the canvas: why the last pixel was not placed, or
// that the picked cell is in an area locked earlier. It takes no room in the page, so the
// canvas never moves for it, lets taps through to the cells under it, and goes away by itself
// after NOTICE_MS (or at once when the page clears it). A refusal is an alert for screen
// readers; a note is said politely.
const props = defineProps<{
  // '' for none
  message: string;
  // A refusal of the last pixel, not a note
  alert: boolean;
  // Changes when the same message is due again (another cell of the same locked area)
  stamp?: string;
}>();

const shown = ref('');
let timer: number | undefined;

watch(
  () => [props.message, props.stamp] as const,
  ([message]) => {
    window.clearTimeout(timer);
    shown.value = message;
    if (message) timer = window.setTimeout(() => (shown.value = ''), NOTICE_MS);
  },
  { immediate: true }
);
onUnmounted(() => window.clearTimeout(timer));
</script>

<template>
  <div class="canvas-notice" aria-live="polite">
    <Transition name="notice">
      <p
        v-if="shown"
        :key="shown"
        class="notice"
        :class="{ alert }"
        :role="alert ? 'alert' : undefined"
      >
        {{ shown }}
      </p>
    </Transition>
  </div>
</template>

<style scoped>
.canvas-notice {
  position: absolute;
  right: 12px;
  bottom: 12px;
  left: 12px;
  z-index: 2;
  display: flex;
  justify-content: center;
  pointer-events: none;
}

.notice {
  max-width: 420px;
  margin: 0;
  padding: 10px 14px;
  border-radius: 12px;
  background: color-mix(in srgb, var(--stage-deep) 92%, transparent);
  box-shadow:
    inset 0 0 0 1px rgb(255 255 255 / 18%),
    0 10px 30px rgb(0 0 0 / 35%);
  color: var(--text);
  font-size: 14px;
  font-weight: 600;
  line-height: 1.35;
  text-align: center;
}

.notice.alert {
  box-shadow:
    inset 0 0 0 1px rgb(255 179 192 / 60%),
    0 10px 30px rgb(0 0 0 / 35%);
  color: var(--error);
}

/* Up from the edge of the canvas; away with a fade */
.notice-enter-active {
  transition:
    opacity 200ms ease-out,
    transform 200ms ease-out;
}

.notice-leave-active {
  transition: opacity 300ms ease-in;
}

.notice-enter-from {
  opacity: 0;
  transform: translateY(8px);
}

.notice-leave-to {
  opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
  .notice-enter-active,
  .notice-leave-active {
    transition: none;
  }
}
</style>
