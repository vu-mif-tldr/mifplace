<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue';
import { useAuth } from '@clerk/vue';
import type { AuthErrorCode, AuthUser } from '@mifplace/shared';
import { getSession, setTokenGetter, type Session } from './auth';
import CanvasPage from './CanvasPage.vue';
import AuthScreen from './components/AuthScreen.vue';
import LoadState from './components/LoadState.vue';

// The page: uses Clerk for sign-in state and asks the backend (GET /api/auth/me) to resolve
// the local account, role, and access policy (including verified @vu.lt / @*.vu.lt email)
// before showing the canvas.

const { isLoaded, isSignedIn, getToken } = useAuth();
setTokenGetter(() => getToken.value());

onUnmounted(() => setTokenGetter(null));

const session = ref<Session | 'loading' | 'failed'>('anonymous');

const user = computed<AuthUser | null>(() =>
  typeof session.value === 'object' && !('denied' in session.value) ? session.value : null
);
const deniedCode = computed<AuthErrorCode | undefined>(() =>
  typeof session.value === 'object' && 'denied' in session.value ? session.value.denied : undefined
);

let requestSeq = 0;

async function loadSession() {
  const seq = ++requestSeq;
  session.value = 'loading';
  try {
    const resolved = await getSession();
    if (seq === requestSeq) session.value = resolved;
  } catch (error) {
    console.error(error);
    if (seq === requestSeq) session.value = 'failed';
  }
}

watch(
  [isLoaded, isSignedIn],
  ([loaded, signedIn]) => {
    if (!loaded) return;
    if (signedIn) {
      void loadSession();
    } else {
      requestSeq++;
      session.value = 'anonymous';
    }
  },
  { immediate: true }
);
</script>

<template>
  <div
    v-if="!isLoaded || (isSignedIn && (session === 'loading' || session === 'failed'))"
    class="wait"
  >
    <LoadState :failed="session === 'failed'" @retry="loadSession" />
  </div>
  <AuthScreen v-else-if="!isSignedIn || session === 'anonymous'" />
  <AuthScreen v-else-if="deniedCode" :denied-code="deniedCode" @verified="loadSession" />
  <CanvasPage v-else-if="user" :user="user" @signed-out="loadSession" />
</template>

<style scoped>
/* LoadState fills its parent */
.wait {
  position: relative;
  height: 100dvh;
}
</style>
