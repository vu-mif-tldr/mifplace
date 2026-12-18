<script setup lang="ts">
import type { CooldownRun } from '../useCooldown';

// The button that places the pixel: a wide white button with the label and an arrow (none while
// no cell is picked: "Pirma pasirink langelį" is a hint, not an action). Dimmed
// while there is nothing to place or the cooldown runs; then the label counts down and the
// button fills from the left, from where the cooldown is to the end by itself (a CSS
// animation, restarted with every new run: a new key).
withDefaults(
  defineProps<{
    label: string;
    disabled: boolean;
    progress?: CooldownRun | null;
    arrow?: boolean;
  }>(),
  { progress: null, arrow: true }
);
defineEmits<{ press: [] }>();
</script>

<template>
  <button type="button" class="confirm" :disabled="disabled" @click="$emit('press')">
    <span
      v-if="progress"
      :key="progress.id"
      class="fill"
      aria-hidden="true"
      :style="{
        '--from': `${progress.fromPercent}%`,
        animationDuration: `${progress.durationMs}ms`,
      }"
    ></span>
    <span class="label">{{ label }}</span>
    <svg
      v-if="arrow"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2.4"
      stroke-linecap="round"
      stroke-linejoin="round"
      class="arrow"
    >
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  </button>
</template>

<style scoped>
.confirm {
  position: relative;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  width: 100%;
  height: 58px;
  padding: 0 20px;
  border: 0;
  border-radius: 18px;
  background: #ffffff;
  color: var(--stage);
  font-size: 16px;
  font-weight: 700;
  /* Digits of one width, so the countdown does not make the button twitch */
  font-variant-numeric: tabular-nums;
  cursor: pointer;
  box-shadow: 0 8px 22px rgb(0 0 0 / 20%);
  transition:
    transform 0.12s ease,
    box-shadow 0.2s ease,
    background-color 0.2s ease;
}

.confirm:hover:not(:disabled) {
  box-shadow: 0 12px 30px rgb(0 0 0 / 30%);
}

.confirm:active:not(:disabled) {
  transform: scale(0.98);
}

.confirm:disabled {
  cursor: default;
  background: rgb(255 255 255 / 16%);
  color: rgb(255 255 255 / 75%);
  box-shadow: none;
}

/* The cooldown filling up behind the label */
.fill {
  position: absolute;
  inset: 0 auto 0 0;
  background: rgb(255 255 255 / 16%);
  animation: refill linear forwards;
}

@keyframes refill {
  from {
    width: var(--from);
  }

  to {
    width: 100%;
  }
}

.label,
.arrow {
  position: relative;
}

@media (max-width: 720px) {
  .confirm {
    height: 54px;
  }
}
</style>
