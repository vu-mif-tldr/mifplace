<script setup lang="ts">
// The sign of the site (logo.svg, nine pixels of the palette) and its name, with a pixel after
// the name that changes colour like the pixels placed on the canvas. Everything is measured in
// em, so a parent sets the size with font-size on .brand (38px by default); the proportions are
// those of the link preview (tools/og-image.html). The logo of the university is not here: the
// sign-in screen has it at the bottom of its card, the canvas page at the end of the ticker.
// The slash is pink as on the link preview, not in the colour held: a dark one would not show.
</script>

<template>
  <span class="brand">
    <img class="logo" src="/logo.svg" alt="" />
    <span class="name">
      VU<span class="slash">/</span>place<span class="cursor" aria-hidden="true"></span>
    </span>
  </span>
</template>

<style scoped>
.brand {
  display: inline-flex;
  align-items: center;
  gap: 0.27em;
  font-family: var(--font-display);
  font-size: 38px;
  font-weight: 700;
  letter-spacing: -0.035em;
  line-height: 1;
}

.logo {
  display: block;
  flex: none;
  width: 0.83em;
  height: 0.83em;
}

.name {
  white-space: nowrap;
}

.slash {
  color: #ff99aa;
}

.cursor {
  display: inline-block;
  width: 0.26em;
  height: 0.26em;
  margin-left: 0.08em;
  background: #ffc90e;
  animation: hue 6s steps(1) infinite;
}

@keyframes hue {
  0% {
    background: #ffc90e;
  }
  17% {
    background: #00a2e8;
  }
  33% {
    background: #22b14c;
  }
  50% {
    background: #ed1c24;
  }
  67% {
    background: #a349a4;
  }
  83% {
    background: #ffffff;
  }
}

@media (prefers-reduced-motion: reduce) {
  .cursor {
    animation: none;
  }
}
</style>
