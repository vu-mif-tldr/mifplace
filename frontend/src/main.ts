import { createApp } from 'vue';
import { clerkPlugin } from '@clerk/vue';
import App from './App.vue';
import { clerkAppearance } from './clerkAppearance';
import { ltLT } from './clerkLocalization';
// The fonts of the page, served with the app (only the subsets a page needs are loaded)
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import '@fontsource/space-grotesk/700.css';
import '@fontsource/jetbrains-mono/700.css';
import './style.css';

async function resolvePublishableKey(): Promise<string> {
  // The backend gives the key it was started with (CLERK_PUBLISHABLE_KEY in .env or app.env),
  // so the same build works with any Clerk instance.
  const response = await fetch('/api/auth/config');
  if (response.ok) {
    const body = (await response.json()) as { publishableKey?: string };
    if (body.publishableKey) return body.publishableKey;
  }
  throw new Error(
    'No Clerk publishable key: GET /api/auth/config gave none. Set CLERK_PUBLISHABLE_KEY ' +
      '(and CLERK_SECRET_KEY) in .env at the repository root and restart the backend, ' +
      'see docs/development.md, Accounts.'
  );
}

const publishableKey = await resolvePublishableKey();
const app = createApp(App);
app.use(clerkPlugin, { publishableKey, localization: ltLT, appearance: clerkAppearance });
app.mount('#app');
