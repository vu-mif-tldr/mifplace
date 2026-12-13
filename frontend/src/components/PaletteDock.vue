<script setup lang="ts">
import type { PaletteColor } from '@mifplace/shared';
import { readableOn } from '../glow';
import { colorName } from '../texts';
import type { CooldownRun } from '../useCooldown';
import ConfirmButton from './ConfirmButton.vue';

// The bar under the canvas, kept small so the canvas is the main thing on the page: the
// palette in one row with the button that places the pixel. The button says what to do (pick a
// cell first, place it at x, y, or how long until the next pixel) and fills up while the
// cooldown runs; screen readers hear only its start and end. A refusal of the last pixel is
// said over the canvas (CanvasNotice), not here. On a narrow screen the palette wraps into two
// rows and the button goes under it.
defineProps<{
  palette: PaletteColor[];
  selectedId: number | undefined;
  placeLabel: string;
  canPlace: boolean;
  // The cooldown running now, or null
  cooldown: CooldownRun | null;
  // Said to screen readers: the cooldown started or ended
  announcement: string;
}>();

defineEmits<{ select: [color: PaletteColor]; place: [] }>();
</script>

<template>
  <footer class="dock">
    <section class="card">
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
          :progress="cooldown"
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
  padding: 14px;
  border-radius: 20px;
  background: rgb(255 255 255 / 10%);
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
  /* 8 px under the card, not 12, over the ticker at the bottom of the column */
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
