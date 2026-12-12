/// <reference types="vite/client" />

// Set by vite.config.ts at build time and Clerk env files
interface ImportMetaEnv {
  // The first 7 characters of the commit hash in the Docker build, "dev" everywhere else
  readonly APP_COMMIT: string;
  readonly VITE_CLERK_PUBLISHABLE_KEY: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
