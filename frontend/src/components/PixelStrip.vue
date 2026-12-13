<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { SIDE_LAYOUT_QUERY, sideLayout, stripColumns, stripRows } from '../layout';
import { stripPixels, type Hole } from '../strip';

// The strip of coloured pixels along the top of the page, the ground of the top bar:
// decoration only. Which pixels show is strip.ts: they keep out of the way of the holes (the
// places of the things in the bar, px from the strip's top left corner) and thin out
// downwards, hanging from the top edge. They pop in one after another when the page opens. As many columns as fit at
// about one cell each (stripCell in layout.ts) and stripRows high, so the strip runs from edge
// to edge in whole, square pixels and sets the height of the bar. Drawn as one SVG with crisp
// edges: neighbours share an edge exactly, with no hairline gaps or overlaps between them.
const props = withDefaults(defineProps<{ holes?: readonly Hole[] }>(), { holes: () => [] });

const stripEl = ref<InstanceType<typeof window.SVGSVGElement> | null>(null);
const columns = ref(48);
const rows = ref(3);
const width = ref(0);

const pixels = computed(() => {
  // The holes come in px; a cell is as high as it is wide
  const cell = width.value > 0 ? width.value / columns.value : 0;
  const holes = cell
    ? props.holes.map(({ left, top, right, bottom }) => ({
        left: left / cell,
        top: top / cell,
        right: right / cell,
        bottom: bottom / cell,
      }))
    : [];
  return stripPixels(columns.value, rows.value, holes);
});

function fit() {
  if (width.value <= 0) return;
  // A narrow or a short window gets smaller pixels, so the canvas keeps its room (layout.ts)
  const side = sideLayout();
  columns.value = stripColumns(width.value, window.innerHeight, side);
  rows.value = stripRows(width.value, window.innerHeight, side);
}

let observer: InstanceType<typeof window.ResizeObserver> | null = null;
// The side layout can turn on or off while the width stays (a window made lower): fit again
const side = typeof window.matchMedia === 'function' ? window.matchMedia(SIDE_LAYOUT_QUERY) : null;
onMounted(() => {
  if (!stripEl.value || typeof window.ResizeObserver === 'undefined') return;
  observer = new window.ResizeObserver(([entry]) => {
    width.value = entry.contentRect.width;
    fit();
  });
  observer.observe(stripEl.value);
  side?.addEventListener('change', fit);
});
onUnmounted(() => {
  observer?.disconnect();
  side?.removeEventListener('change', fit);
});
</script>

<template>
  <svg
    ref="stripEl"
    class="pixel-strip"
    :viewBox="`0 0 ${columns} ${rows}`"
    preserveAspectRatio="none"
    shape-rendering="crispEdges"
    aria-hidden="true"
    :style="{ aspectRatio: `${columns} / ${rows}` }"
  >
    <rect
      v-for="pixel in pixels"
      :key="`${pixel.x},${pixel.y}`"
      :x="pixel.x"
      :y="pixel.y"
      width="1"
      height="1"
      :fill="pixel.color"
      :style="{ animationDelay: pixel.delay }"
    />
  </svg>
</template>

<style scoped>
.pixel-strip {
  display: block;
  width: 100%;
  height: auto;
  pointer-events: none;
}

rect {
  transform-box: fill-box;
  transform-origin: center;
  animation: pop-in 0.5s cubic-bezier(0.2, 0.9, 0.3, 1.3) both;
}

@keyframes pop-in {
  from {
    opacity: 0;
    transform: scale(0.3);
  }

  to {
    opacity: 1;
    transform: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  rect {
    animation: none;
  }
}
</style>
