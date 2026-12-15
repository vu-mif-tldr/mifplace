import vue from '@vitejs/plugin-vue';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { LEGAL_PAGES } from '../shared/src/legal.ts';

// The rules and the privacy policy at their addresses in the dev server too, as the backend
// serves them (backend/src/app.ts): /terms is public/terms.html. Without it the dev server
// would answer /terms with the app.
function legalPages(): Plugin {
  return {
    name: 'mifplace-legal-pages',
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        const url = req.url ?? '';
        const queryAt = url.includes('?') ? url.indexOf('?') : url.length;
        const route = url.slice(0, queryAt).replace(/(.)\/$/, '$1');
        // A path starts with "/", so no key of Object.prototype can match
        const file = (LEGAL_PAGES as Record<string, string>)[route];
        if (file) req.url = `/${file}${url.slice(queryAt)}`;
        next();
      });
    },
  };
}

export default defineConfig({
  plugins: [vue(), legalPages()],
  // The commit of the build (docs/development.md, "Versions"): APP_COMMIT from the Docker
  // build, "dev" everywhere else
  define: {
    'import.meta.env.APP_COMMIT': JSON.stringify(process.env.APP_COMMIT || 'dev'),
  },
  // @mifplace/shared from its TypeScript sources: no build of shared/dist is needed for the
  // dev server, the bundle and the tests. The rest are Vite's defaults, which these settings replace.
  resolve: { conditions: ['@mifplace/source', 'module', 'browser', 'development|production'] },
  ssr: {
    resolve: { conditions: ['@mifplace/source', 'module', 'node', 'development|production'] },
  },
  server: {
    // IPv4 explicitly: "localhost" may resolve to ::1 only (e.g. in the dev container),
    // and the port forwarding of VS Code and Codespaces connects to 127.0.0.1
    host: '127.0.0.1',
    // Forward /api requests to the backend to avoid CORS errors. ws: also the WebSocket
    // upgrade of /api/ws; a plain string target proxies HTTP only.
    proxy: {
      '/api': { target: 'http://127.0.0.1:3000', ws: true },
    },
  },
  test: {
    globals: true,
    // In CI also a JUnit report, uploaded to Codecov Test Analytics (failed and flaky tests)
    reporters: process.env.CI ? ['default', 'junit'] : ['default'],
    outputFile: { junit: 'test-results/junit.xml' },
    coverage: {
      // lcov is uploaded to Codecov by CI
      reporter: ['text', 'lcov'],
      include: ['src/**/*.{ts,vue}'],
      exclude: ['src/**/*.test.ts'],
    },
  },
});
