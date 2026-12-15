<script setup lang="ts">
import { PRIVACY_PATH, TERMS_PATH } from '@mifplace/shared';
import { legalTexts as t } from '../texts';

// The links to the rules and the privacy policy (FR-26) under the sign-in card and the sign-up
// form. They are pages of their own outside the app (shared/src/legal.ts), so plain links.
</script>

<template>
  <nav class="legal" :aria-label="t.label">
    <a :href="TERMS_PATH">{{ t.terms }}</a>
    <span aria-hidden="true">·</span>
    <a :href="PRIVACY_PATH">{{ t.privacy }}</a>
  </nav>
</template>

<style scoped>
.legal {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 4px 8px;
  font-size: 12px;
  line-height: 1.45;
  color: rgb(255 255 255 / 55%);
}

.legal a {
  color: inherit;
  text-decoration: underline;
  text-decoration-color: rgb(255 255 255 / 30%);
  text-underline-offset: 3px;
}

.legal a:hover {
  color: #ffffff;
  text-decoration-color: #ffffff;
}
</style>
