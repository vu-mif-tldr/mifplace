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
  const fromBuild = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;
  if (fromBuild) return fromBuild;

  // In the Docker image the backend provides the runtime publishable key
  // from app.env, so the same image works with any Clerk instance.
  const response = await fetch('/api/auth/config');
  if (response.ok) {
    const body = (await response.json()) as { publishableKey?: string };
    if (body.publishableKey) return body.publishableKey;
  }
  throw new Error('Add your Clerk Publishable Key (VITE_CLERK_PUBLISHABLE_KEY) to .env.local');
}

const publishableKey = await resolvePublishableKey();
const app = createApp(App);
app.use(clerkPlugin, { publishableKey, localization: ltLT, appearance: clerkAppearance });
app.mount('#app');
