<script setup lang="ts">
import type { PaletteColor } from '@mifplace/shared';
import { readableOn } from '../glow';
import { colorName } from '../texts';
import type { CooldownRun } from '../useCooldown';
import ConfirmButton from './ConfirmButton.vue';

// The bar under the canvas, kept small so the canvas is the main thing on the page: a hint (or
// the error of the last pixel), the progress bar of the cooldown, then the palette in one row
// with the button that places the pixel. While the cooldown runs, the bar fills up and the
// button counts down (the page gives its label); screen readers hear only its start and end. On a narrow screen the palette wraps into two rows and
// the button goes under it.
//
// The hint keeps one height: under it, hidden, lie the longest hints the page may show, so the
// bar does not grow or shrink when the hint changes. Otherwise the canvas above would move with
// it, and on a phone the cell just picked would slide from under the finger.
defineProps<{
  palette: PaletteColor[];
  selectedId: number | undefined;
  hint: string;
  // The longest hints the page may show, for the height of the hint
  hintsToFit: string[];
  error: string;
  placeLabel: string;
  canPlace: boolean;
  // The cooldown running now, or null: the bar is full
  cooldown: CooldownRun | null;
  // Said to screen readers: the cooldown started or ended
  announcement: string;
}>();

defineEmits<{ select: [color: PaletteColor]; place: [] }>();
</script>

<template>
  <footer class="dock">
    <section class="card">
      <div class="status">
        <span class="dot" :class="{ ready: canPlace }"></span>
        <div class="messages">
          <p v-for="(reserve, i) in hintsToFit" :key="i" class="message reserve" aria-hidden="true">
            {{ reserve }}
          </p>
          <p v-if="error" :key="error" class="message error" role="alert">{{ error }}</p>
          <p v-else class="message">{{ hint }}</p>
        </div>
      </div>
      <div class="progress">
        <span
          v-if="cooldown"
          :key="cooldown.id"
          class="fill running"
          :style="{
            '--from': `${cooldown.fromPercent}%`,
            animationDuration: `${cooldown.durationMs}ms`,
          }"
        ></span>
        <span v-else class="fill"></span>
      </div>
      <p class="announcement" aria-live="polite">{{ announcement }}</p>
      <div class="controls">
        <div class="palette">
          <button
            v-for="swatch in palette"
            :key="swatch.id"
            type="button"
            class="swatch"
            :class="{ selected: swatch.id === selectedId }"
            :title="colorName(swatch.color)"
            :style="{ backgroundColor: swatch.color }"
            @click="$emit('select', swatch)"
          >
            <svg
              v-if="swatch.id === selectedId"
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              :stroke="readableOn(swatch.color)"
              stroke-width="3"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path d="M5 12.5l4.5 4.5L19 7.5" />
            </svg>
          </button>
        </div>
        <ConfirmButton
          class="place"
          :label="placeLabel"
          :disabled="!canPlace"
          @press="$emit('place')"
        />
      </div>
    </section>
  </footer>
</template>

<style scoped>
.dock {
  display: flex;
  justify-content: center;
  padding: 14px 16px 16px;
}

.card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  width: 100%;
  max-width: 960px;
  box-sizing: border-box;
  padding: 12px 14px 14px;
  border-radius: 20px;
  background: rgb(255 255 255 / 10%);
}

.status {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 20px;
}

.dot {
  flex-shrink: 0;
  width: 10px;
  height: 10px;
  border-radius: 3px;
  background: #ffffff;
  transition: background-color 0.3s ease;
}

.dot.ready {
  background: var(--ok);
}

/* The hint over the hidden longest ones, in one cell: as high as the highest of them */
.messages {
  display: grid;
  flex: 1;
  min-width: 0;
}

.messages > * {
  grid-area: 1 / 1;
  align-self: center;
}

.message {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  line-height: 1.35;
}

/* As high as an error, which has a frame around it */
.reserve {
  visibility: hidden;
  padding: 4px 0;
}

.error {
  justify-self: start;
  animation: error-in 240ms ease-out;
  padding: 4px 10px;
  border-radius: 8px;
  background: rgb(255 179 192 / 16%);
  box-shadow: inset 0 0 0 1px rgb(255 179 192 / 45%);
}

/* A refusal arrives with a short nudge, so it is seen where the hint was */
@keyframes error-in {
  0% {
    opacity: 0;
    transform: translateX(-6px);
  }
  60% {
    transform: translateX(3px);
  }
  100% {
    opacity: 1;
    transform: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .error {
    animation: none;
  }
}

/* The cooldown: full while a pixel may be placed. While it runs the bar fills from where the
   cooldown is to the end by itself (a CSS animation, restarted with every new state). */
.progress {
  height: 3px;
  overflow: hidden;
  border-radius: 2px;
  background: rgb(255 255 255 / 18%);
}

.fill {
  display: block;
  width: 100%;
  height: 100%;
  border-radius: 2px;
  background: var(--ok);
}

.fill.running {
  background: rgb(255 255 255 / 70%);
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

/* For screen readers only */
.announcement {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}

.controls {
  display: flex;
  align-items: center;
  gap: 14px;
}

.palette {
  display: flex;
  flex: 1;
  gap: 6px;
  min-width: 0;
}

.swatch {
  position: relative;
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  min-width: 0;
  height: 42px;
  padding: 0;
  border: 0;
  border-radius: 10px;
  cursor: pointer;
  box-shadow: inset 0 0 0 1px rgb(255 255 255 / 22%);
  transition:
    transform 0.16s cubic-bezier(0.2, 0.9, 0.3, 1.3),
    box-shadow 0.16s ease;
}

.swatch:hover {
  transform: translateY(-2px);
}

.swatch:active {
  transform: scale(0.94);
}

/* Two rings, bordo then white, so the selection shows on a white and on a dark swatch */
.swatch.selected {
  z-index: 1;
  box-shadow:
    0 0 0 3px var(--stage),
    0 0 0 5px #ffffff;
}

.swatch svg {
  width: 18px;
  height: 18px;
}

/* The button beside the palette: as wide as its label */
.controls .place {
  flex: none;
  width: auto;
  height: 46px;
  padding: 0 22px;
  border-radius: 14px;
  font-size: 15px;
}

/* Too narrow for one row: the palette in two rows, the button under it */
@media (max-width: 960px) {
  .controls {
    flex-direction: column;
    align-items: stretch;
    gap: 12px;
  }

  .palette {
    display: grid;
    grid-template-columns: repeat(8, minmax(0, 1fr));
    gap: 7px;
  }

  .swatch {
    height: 38px;
  }

  .controls .place {
    width: 100%;
    height: 50px;
  }
}

@media (max-width: 720px) {
  .dock {
    padding: 10px 12px 12px;
  }
}

/* The side layout (layout.ts, SIDE_LAYOUT_QUERY): the bar stands right of the canvas, in the
   middle of its column, as the canvas is in the middle of its own. The palette in two rows and
   the button under it, whatever the width; the card a little tighter, as every pixel of height
   counts. Auto margins, not justify-content: center, so a column too short for the card starts
   at the card's top and scrolls down to its button. */
@media (orientation: landscape) and (max-height: 500px) {
  /* 8 px under the card, not 12: at 480x320 a two-line hint then still fits the column, and
     it does not scroll by a couple of pixels under the thumb */
  .dock {
    flex-direction: column;
    /* Not the centre of the stacked bar: in a column it would centre the card and push its
       top out of reach when the card is higher than the column */
    justify-content: normal;
    padding: 0 16px 8px 8px;
  }

  .card {
    flex-shrink: 0;
    margin-block: auto;
    gap: 8px;
    padding: 10px 12px 12px;
    border-radius: 18px;
  }

  .controls {
    flex-direction: column;
    align-items: stretch;
    gap: 10px;
  }

  .palette {
    display: grid;
    grid-template-columns: repeat(8, minmax(0, 1fr));
    gap: 6px;
  }

  /* As high as on a phone held upright: the side column must not shrink what a finger taps */
  .swatch {
    height: 38px;
  }

  /* A countdown of an hour or more (1:02:04) stays on one line in a 240 px button */
  .controls .place {
    width: 100%;
    height: 44px;
    padding: 0 12px;
    white-space: nowrap;
  }
}
</style>
