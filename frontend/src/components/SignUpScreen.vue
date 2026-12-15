<script setup lang="ts">
import { SignUp } from '@clerk/vue';
import { authTexts as t } from '../texts';
import LegalLinks from './LegalLinks.vue';
import PixelField from './PixelField.vue';

// The sign-up page of an invitation (signUpPage.ts): Clerk's sign-up form, in Lithuanian and
// in the colours of the site like its other windows (main.ts), over the same stage as the
// sign-in screen. Clerk reads the ticket from the address itself: the address of the
// invitation is already verified, so the form asks only for what the instance still needs.
// Once the account is made Clerk signs the person in and goes to the canvas. Its links to sign
// in and to the waitlist (an expired invitation) lead to the sign-in screen of the page, not
// to the English Account Portal. Clerk's checkbox of consent to the rules and the privacy
// policy (Clerk Dashboard → Compliance → Legal) is in the form; the links are under it too.
</script>

<template>
  <div class="sign-up">
    <PixelField />
    <main class="form">
      <SignUp fallback-redirect-url="/" sign-in-url="/" waitlist-url="/" />
      <p class="disclaimer">{{ t.disclaimer }}</p>
      <LegalLinks class="legal" />
    </main>
  </div>
</template>

<style scoped>
/* The stage of AuthScreen: the bordo lit from below, pixels coming and going behind */
.sign-up {
  position: relative;
  min-height: 100dvh;
  box-sizing: border-box;
  display: grid;
  place-items: center;
  padding: 40px 16px;
  overflow: hidden;
  background:
    radial-gradient(
      70% 55% at 50% 100%,
      color-mix(in srgb, var(--glow) 26%, transparent),
      transparent
    ),
    var(--stage);
}

.form {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 18px;
}

/* Under the card, over the pixels of the stage: on a pill of the card's colour, so a pixel
   passing behind does not hide the text */
.disclaimer,
.legal {
  margin: 0;
  padding: 5px 12px;
  border: 1px solid rgb(255 255 255 / 8%);
  border-radius: 999px;
  background: color-mix(in srgb, var(--stage-deep) 82%, transparent);
  backdrop-filter: blur(14px);
  font-size: 12px;
  line-height: 1.45;
  text-align: center;
  color: rgb(255 255 255 / 60%);
}
</style>
