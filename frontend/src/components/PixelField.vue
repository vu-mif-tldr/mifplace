<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';
import { runField } from '../pixelField';

// The backdrop of the sign-in screen: pixels that come and go on a faint grid (pixelField.ts)
const canvas = ref<HTMLCanvasElement | null>(null);
let stop: (() => void) | undefined;

onMounted(() => {
  if (canvas.value) stop = runField(canvas.value);
});

onUnmounted(() => stop?.());
</script>

<template>
  <canvas ref="canvas" class="pixel-field" aria-hidden="true"></canvas>
</template>

<style scoped>
/* Faint in the middle, where the card lies, full at the edges */
.pixel-field {
  position: fixed;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  mask-image: radial-gradient(ellipse 55% 60% at 50% 50%, rgb(0 0 0 / 18%), #000 85%);
}
</style>
