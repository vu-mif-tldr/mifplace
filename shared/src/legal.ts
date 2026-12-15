// The rules and the privacy policy (FR-26, MP-168): pages of their own outside the app
// (frontend/public/terms.html, privacy.html), at these addresses. The backend serves them
// without a session (backend/src/app.ts), the Vite dev server too (frontend/vite.config.ts).
// The page links to them from the sign-in screen, the sign-up form, the account menu and
// Clerk's windows; the same addresses are set in Clerk (Compliance → Legal), see
// docs/development.md.
export const LEGAL_PAGES = {
  '/terms': 'terms.html',
  '/privacy': 'privacy.html',
} as const;

export type LegalPath = keyof typeof LEGAL_PAGES;

export const TERMS_PATH: LegalPath = '/terms';
export const PRIVACY_PATH: LegalPath = '/privacy';

// Where a person writes about a block, a drawing that breaks the rules or their data: the
// contact named in both pages, forwarded by Cloudflare Email Routing (deploy/README.md). The
// screen of a blocked account shows it too.
export const CONTACT_EMAIL = 'privacy@vu.place';
