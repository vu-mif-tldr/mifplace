<script setup lang="ts">
import { computed, ref } from 'vue';
import { Show, SignInButton, UserButton, useClerk, useUser } from '@clerk/vue';
import {
  AccountEmailSchema,
  hasSubaddress,
  isAllowedEmail,
  type AuthErrorCode,
} from '@mifplace/shared';
import { authError, authTexts as t } from '../texts';
import BrandMark from './BrandMark.vue';

// What a visitor sees instead of the canvas:
// 1. Signed out: Clerk Sign In (modal flow) and Join the waitlist: sign-ups are in Clerk's
//    waitlist mode, so a newcomer asks to join and signs up once approved.
// 2. Signed in without a verified @vu.lt / @*.vu.lt email: an inline VU email verification
//    gate backed by Clerk's EmailAddress OTP flow.
// 3. Denied for another reason (e.g. banned): refusal notice + Clerk UserButton.
const props = defineProps<{
  deniedCode?: AuthErrorCode;
}>();

const emit = defineEmits<{
  verified: [];
}>();

const { user } = useUser();
const clerk = useClerk();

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
    <div class="column">
      <header class="intro">
        <span class="ring" :class="{ busy }">
          <BrandMark :size="36" :name="false" />
        </span>
        <h1>VU/place</h1>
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
          <button type="button" class="secondary" @click="clerk?.openWaitlist()">
            {{ t.joinWaitlist }}
          </button>
        </div>
      </Show>
    </div>
  </div>
</template>

<style scoped>
/* The same bordo as the canvas page, lit from below in the neutral light: nobody holds a
   colour yet. The canvas itself is not shown before sign-in. */
.auth {
  min-height: 100dvh;
  box-sizing: border-box;
  display: grid;
  place-items: center;
  padding: 40px 24px;
  background:
    radial-gradient(
      70% 55% at 50% 100%,
      color-mix(in srgb, var(--glow) 30%, transparent),
      transparent
    ),
    var(--stage);
}

.column {
  width: 100%;
  max-width: 360px;
  display: flex;
  flex-direction: column;
  gap: 36px;
}

.intro {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
}

.ring {
  position: relative;
  display: grid;
  place-items: center;
  width: 96px;
  height: 96px;
  margin-bottom: 24px;
}

.ring::before {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: 50%;
  background: var(--glow);
  mask: radial-gradient(circle closest-side, transparent calc(100% - 5px), #000 calc(100% - 4px));
}

.ring.busy::before {
  background: conic-gradient(var(--glow) 0 28%, rgb(255 255 255 / 16%) 0);
  animation: turn 1.1s linear infinite;
}

@keyframes turn {
  to {
    transform: rotate(360deg);
  }
}

h1 {
  margin: 0;
  font-family: var(--font-display);
  font-size: 44px;
  line-height: 1;
  font-weight: 700;
  letter-spacing: -0.03em;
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
  gap: 14px;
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
  height: 46px;
  box-sizing: border-box;
  padding: 0 14px;
  border: 1px solid rgb(255 255 255 / 22%);
  border-radius: 12px;
  background: rgb(0 0 0 / 24%);
  color: var(--text);
  font-size: 15px;
}

.field input:focus {
  outline: none;
  border-color: #ffffff;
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

.submit {
  width: 100%;
  height: 52px;
  border: 0;
  border-radius: 26px;
  background: #ffffff;
  color: var(--ink);
  font-size: 16px;
  font-weight: 600;
  cursor: pointer;
}

.submit:hover:not(:disabled) {
  opacity: 0.92;
}

.submit:disabled {
  opacity: 0.55;
  cursor: default;
}

.secondary {
  width: 100%;
  height: 52px;
  border: 1px solid rgb(255 255 255 / 28%);
  border-radius: 26px;
  background: rgb(255 255 255 / 8%);
  color: var(--text);
  font-size: 16px;
  font-weight: 600;
  cursor: pointer;
}

.secondary:hover {
  background: rgb(255 255 255 / 14%);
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
</style>
