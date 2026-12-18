<script setup lang="ts">
import { computed, ref } from 'vue';
import { Show, SignInButton, SignUpButton, UserButton, useClerk, useUser } from '@clerk/vue';
import {
  AccountEmailSchema,
  CONTACT_EMAIL,
  hasSubaddress,
  isAllowedEmail,
  type AuthErrorCode,
} from '@mifplace/shared';
import { authError, authTexts as t } from '../texts';
import BrandMark from './BrandMark.vue';
import LegalLinks from './LegalLinks.vue';
import PixelField from './PixelField.vue';

// What a visitor sees instead of the canvas:
// 1. Signed out: Clerk Sign In (modal flow) and, next to it, the button of the instance's
//    sign-up mode (Clerk Dashboard → Configure → Restrictions): Sign up in Open mode, Join the
//    waitlist in Waitlist mode, none in Invite-only mode (an invitation leads to /sign-up).
// 2. Signed in without a verified @vu.lt / @*.vu.lt email: an inline VU email verification
//    gate backed by Clerk's EmailAddress OTP flow.
// 3. Denied for another reason (e.g. banned): refusal notice + Clerk UserButton. A blocked
//    account is also told where to ask for the block to be reviewed.
const props = defineProps<{
  deniedCode?: AuthErrorCode;
}>();

const emit = defineEmits<{
  verified: [];
}>();

const { user } = useUser();
const clerk = useClerk();

// The sign-up mode of the instance, from the environment Clerk loaded before this screen shows.
// Clerk has no public getter for it: clerk-js 6 keeps it in __internal_environment (formerly
// __unstable__environment), and clerk-js is loaded from the CDN by its major version, so it may
// move. Then the mode is unknown and the Sign up button stays: Clerk's sign-up form follows the
// mode itself (in Waitlist mode it offers the waitlist).
type SignUpMode = 'public' | 'restricted' | 'waitlist';
type ClerkEnvironment = { userSettings?: { signUp?: { mode?: SignUpMode } } } | null;
const signUpMode = computed(() => {
  const loaded = clerk.value as unknown as {
    __internal_environment?: ClerkEnvironment;
    __unstable__environment?: ClerkEnvironment;
  } | null;
  const environment = loaded?.__internal_environment ?? loaded?.__unstable__environment;
  return environment?.userSettings?.signUp?.mode;
});

const needsVuEmail = computed(
  () => props.deniedCode === 'email_not_allowed' || props.deniedCode === 'email_not_verified'
);
const deniedMessage = computed(() =>
  props.deniedCode && !needsVuEmail.value ? authError(props.deniedCode) : undefined
);

type PendingEmail = {
  emailAddress: string;
  verification?: { status?: string | null } | null;
  prepareVerification: (params: { strategy: 'email_code' }) => Promise<unknown>;
  attemptVerification: (params: { code: string }) => Promise<unknown>;
};

const email = ref('');
const code = ref('');
const step = ref<'email' | 'code'>('email');
const pending = ref<PendingEmail | null>(null);
const busy = ref(false);
const error = ref('');

function clerkErrorMessage(err: unknown): string {
  const errors = (err as { errors?: Array<{ longMessage?: string; message?: string }> } | null)
    ?.errors;
  const first = errors?.[0];
  return first?.longMessage || first?.message || authError('internal');
}

async function onSendCode() {
  if (busy.value) return;
  error.value = '';
  const parsed = AccountEmailSchema.safeParse(email.value);
  if (!parsed.success) {
    error.value = t.invalidEmail;
    return;
  }
  const normalized = parsed.data;
  if (!isAllowedEmail(normalized, ['vu.lt']) || hasSubaddress(normalized)) {
    error.value = t.vuEmailRequired;
    return;
  }
  const currentUser = user.value;
  if (!currentUser) {
    error.value = authError('internal');
    return;
  }

  busy.value = true;
  try {
    const existing = currentUser.emailAddresses.find(
      (entry) => entry.emailAddress.trim().toLowerCase() === normalized
    ) as PendingEmail | undefined;

    if (existing?.verification?.status === 'verified') {
      emit('verified');
      return;
    }

    const resource =
      existing ??
      ((await currentUser.createEmailAddress({ email: normalized })) as unknown as PendingEmail);

    await resource.prepareVerification({ strategy: 'email_code' });
    pending.value = resource;
    email.value = normalized;
    code.value = '';
    step.value = 'code';
  } catch (err) {
    error.value = clerkErrorMessage(err);
  } finally {
    busy.value = false;
  }
}

async function onVerifyCode() {
  if (busy.value || !pending.value) return;
  error.value = '';
  const trimmed = code.value.trim();
  if (!trimmed) {
    error.value = t.enterCode;
    return;
  }
  busy.value = true;
  try {
    await pending.value.attemptVerification({ code: trimmed });
    await user.value?.reload();
    emit('verified');
  } catch (err) {
    error.value = clerkErrorMessage(err);
  } finally {
    busy.value = false;
  }
}

async function onResendCode() {
  if (busy.value || !pending.value) return;
  error.value = '';
  busy.value = true;
  try {
    await pending.value.prepareVerification({ strategy: 'email_code' });
  } catch (err) {
    error.value = clerkErrorMessage(err);
  } finally {
    busy.value = false;
  }
}

function resetEmailStep() {
  step.value = 'email';
  pending.value = null;
  code.value = '';
  error.value = '';
}
</script>

<template>
  <div class="auth">
    <PixelField />
    <main class="card" :class="{ busy }">
      <header class="intro">
        <h1><BrandMark /></h1>
        <p class="about">{{ t.about }}</p>
      </header>

      <form
        v-if="needsVuEmail && step === 'email'"
        class="panel"
        novalidate
        @submit.prevent="onSendCode"
      >
        <h2>{{ t.vuEmailTitle }}</h2>
        <p class="lead">{{ t.vuEmailLead }}</p>
        <label class="field">
          <span class="label">{{ t.email }}</span>
          <input
            v-model="email"
            type="email"
            autocomplete="email"
            :placeholder="t.emailExample"
            :disabled="busy"
          />
        </label>
        <p v-if="error" class="message error" role="alert">{{ error }}</p>
        <button type="submit" class="submit" :disabled="busy">{{ t.sendCode }}</button>
        <Show when="signed-in">
          <div class="account">
            <UserButton />
          </div>
        </Show>
      </form>

      <form
        v-else-if="needsVuEmail && step === 'code'"
        class="panel"
        novalidate
        @submit.prevent="onVerifyCode"
      >
        <h2>{{ t.vuEmailTitle }}</h2>
        <p class="lead">{{ t.codeLead(email) }}</p>
        <label class="field">
          <span class="label">{{ t.codeLabel }}</span>
          <input
            v-model="code"
            type="text"
            inputmode="numeric"
            autocomplete="one-time-code"
            :placeholder="t.codePlaceholder"
            :disabled="busy"
          />
        </label>
        <p v-if="error" class="message error" role="alert">{{ error }}</p>
        <button type="submit" class="submit" :disabled="busy">{{ t.verifyCode }}</button>
        <nav class="links">
          <button type="button" class="link" :disabled="busy" @click="onResendCode">
            {{ t.resendCode }}
          </button>
          <button type="button" class="link" :disabled="busy" @click="resetEmailStep">
            {{ t.changeEmail }}
          </button>
        </nav>
        <Show when="signed-in">
          <div class="account">
            <UserButton />
          </div>
        </Show>
      </form>

      <section v-else-if="deniedMessage" class="panel" role="alert">
        <p class="message error">{{ deniedMessage }}</p>
        <p v-if="deniedCode === 'banned'" class="lead contact">
          {{ t.bannedAppeal }}
          <a class="mail" :href="`mailto:${CONTACT_EMAIL}`">{{ CONTACT_EMAIL }}</a>
        </p>
        <Show when="signed-in">
          <div class="account">
            <UserButton />
          </div>
        </Show>
      </section>

      <Show v-else when="signed-out">
        <div class="actions">
          <SignInButton mode="modal">
            <button type="button" class="submit">{{ t.signIn }}</button>
          </SignInButton>
          <button
            v-if="signUpMode === 'waitlist'"
            type="button"
            class="secondary"
            @click="clerk?.openWaitlist()"
          >
            {{ t.joinWaitlist }}
          </button>
          <SignUpButton v-else-if="signUpMode !== 'restricted'" mode="modal">
            <button type="button" class="secondary">{{ t.signUp }}</button>
          </SignUpButton>
          <p class="audience">{{ t.audience }}</p>
        </div>
      </Show>
      <footer class="credit">
        <img class="vu-logo" src="/vu-logo.png" alt="Vilniaus universitetas" />
        <p class="disclaimer">{{ t.disclaimer }}</p>
      </footer>
      <LegalLinks class="legal" />
    </main>
  </div>
</template>

<style scoped>
/* The same bordo as the canvas page, lit from below in the neutral light: nobody holds a
   colour yet. Behind the card pixels come and go (PixelField); the real canvas is not shown
   before sign-in. */
.auth {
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

.card {
  position: relative;
  width: 100%;
  max-width: 400px;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 32px;
  padding: 36px 32px 32px;
  border: 1px solid rgb(255 255 255 / 12%);
  border-radius: 28px;
  background: color-mix(in srgb, var(--stage-deep) 82%, transparent);
  backdrop-filter: blur(14px);
  box-shadow:
    0 1px 0 rgb(255 255 255 / 8%) inset,
    0 30px 80px -20px rgb(0 0 0 / 55%);
  animation: rise 0.5s ease-out both;
}

/* Waiting for Clerk: a light runs along the top edge of the card */
.card.busy::before {
  content: '';
  position: absolute;
  top: -1px;
  left: 28px;
  right: 28px;
  height: 2px;
  border-radius: 1px;
  background: linear-gradient(90deg, transparent, var(--glow), transparent) 0 0 / 40% 100% no-repeat;
  animation: run 1.1s linear infinite;
}

@keyframes run {
  from {
    background-position: -40% 0;
  }
  to {
    background-position: 140% 0;
  }
}

@keyframes rise {
  from {
    opacity: 0;
    transform: translateY(12px);
  }
}

/* The sign and the name in the middle of the card, as large as the card allows on a narrow
   phone (BrandMark is measured in em) */
.intro {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
}

h1 {
  margin: 0;
  line-height: 1;
}

h1 .brand {
  font-size: clamp(34px, 11vw, 46px);
}

h2 {
  margin: 0;
  font-size: 20px;
  font-weight: 600;
}

.about {
  margin: 14px 0 0;
  font-size: 16px;
  line-height: 1.5;
  color: var(--muted);
}

.lead {
  margin: 0;
  font-size: 15px;
  line-height: 1.5;
  color: var(--muted);
  overflow-wrap: anywhere;
}

.actions,
.panel {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.audience {
  margin: 6px 0 0;
  font-size: 13px;
  line-height: 1.45;
  text-align: center;
  color: rgb(255 255 255 / 62%);
}

/* At the bottom of the card, under a thin line: the logo of the university, whose community the
   canvas is for, and next to it the line that the project is not the university's own. The
   logo is high enough to read its words; the line wraps beside it on a narrow phone. */
.credit {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 14px;
  margin-top: -8px;
  padding-top: 18px;
  border-top: 1px solid rgb(255 255 255 / 10%);
}

/* Under the credit line, closer to it than the gap of the card */
.legal {
  margin-top: -18px;
}

.vu-logo {
  display: block;
  flex: none;
  width: auto;
  height: 40px;
}

.disclaimer {
  margin: 0;
  padding-left: 14px;
  border-left: 1px solid rgb(255 255 255 / 22%);
  font-size: 12px;
  line-height: 1.45;
  color: rgb(255 255 255 / 55%);
}

.field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.label {
  font-size: 14px;
  font-weight: 500;
  color: var(--text);
}

.field input {
  width: 100%;
  height: 48px;
  box-sizing: border-box;
  padding: 0 14px;
  border: 1px solid rgb(255 255 255 / 22%);
  border-radius: 14px;
  background: rgb(0 0 0 / 22%);
  color: var(--text);
  font-size: 15px;
  transition:
    border-color 0.15s,
    box-shadow 0.15s;
}

.field input::placeholder {
  color: rgb(255 255 255 / 40%);
}

.field input:focus {
  outline: none;
  border-color: #ffffff;
  box-shadow: 0 0 0 4px rgb(255 255 255 / 12%);
}

.message.error {
  margin: 0;
  font-size: 14px;
  line-height: 1.45;
  color: var(--error);
}

.account {
  display: flex;
  align-items: center;
  padding-top: 4px;
}

.submit,
.secondary {
  width: 100%;
  height: 52px;
  border-radius: 26px;
  font-size: 16px;
  font-weight: 600;
  cursor: pointer;
  transition:
    transform 0.12s,
    background-color 0.15s,
    border-color 0.15s,
    box-shadow 0.15s;
}

.submit {
  border: 0;
  background: #ffffff;
  color: var(--ink);
  box-shadow: 0 8px 24px -10px rgb(0 0 0 / 60%);
}

.submit:hover:not(:disabled) {
  box-shadow:
    0 8px 24px -10px rgb(0 0 0 / 60%),
    0 0 0 4px rgb(255 255 255 / 18%);
}

.submit:active:not(:disabled),
.secondary:active {
  transform: scale(0.985);
}

.submit:disabled {
  opacity: 0.55;
  cursor: default;
}

.secondary {
  border: 1px solid rgb(255 255 255 / 26%);
  background: rgb(255 255 255 / 6%);
  color: var(--text);
}

.secondary:hover {
  background: rgb(255 255 255 / 12%);
  border-color: rgb(255 255 255 / 45%);
}

.links {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
}

.link {
  padding: 6px 0;
  border: 0;
  background: none;
  color: var(--text);
  font-size: 14px;
  text-decoration: underline;
  text-decoration-color: rgb(255 255 255 / 35%);
  text-underline-offset: 4px;
  cursor: pointer;
}

.link:hover:not(:disabled) {
  text-decoration-color: #ffffff;
}

/* The contact address under the refusal of a blocked account */
.mail {
  color: var(--text);
  text-decoration: underline;
  text-decoration-color: rgb(255 255 255 / 35%);
  text-underline-offset: 4px;
}

.mail:hover {
  text-decoration-color: #ffffff;
}

@media (max-width: 480px) {
  .card {
    padding: 28px 22px 24px;
    border-radius: 24px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .card,
  .card.busy::before {
    animation: none;
  }
}
</style>
