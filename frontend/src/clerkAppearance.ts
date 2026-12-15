import { PRIVACY_PATH, TERMS_PATH } from '@mifplace/shared';

// The look of Clerk's own windows (sign-in, waitlist, user menu and profile), passed to
// clerkPlugin in main.ts. Without it they follow the system's light or dark mode in Clerk's
// grey; here they are cards of the page like the one of the sign-in screen: deep bordo, white
// text, a white pill button with ink text, the name in Space Grotesk, our logo.
// Clerk takes plain colours, so the values of style.css are repeated here.
const STAGE_DEEP = '#5c0030';
const INK = '#2b0016';
// Inputs and the footer of a card: a step darker than the card
const DEEPER = '#4a0027';
const ERROR = '#ffb3c0';
const FONT_BODY = "'Inter', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
const FONT_DISPLAY = `'Space Grotesk', ${FONT_BODY}`;

export const clerkAppearance = {
  variables: {
    colorBackground: STAGE_DEEP,
    colorForeground: '#ffffff',
    colorMutedForeground: 'rgb(255 255 255 / 72%)',
    colorPrimary: '#ffffff',
    colorPrimaryForeground: INK,
    colorInput: DEEPER,
    colorInputForeground: '#ffffff',
    // Borders, hovers and dividers are shades of it
    colorNeutral: '#ffffff',
    colorDanger: ERROR,
    fontFamily: FONT_BODY,
    borderRadius: '14px',
  },
  options: {
    // The sign of the site, transparent (npm run icons -w tools); logo.png, the same, is set in
    // the Clerk Dashboard for the emails and the Account Portal
    logoImageUrl: '/logo.svg',
    // The links "Sąlygos" and "Privatumas" in the footer of Clerk's windows (FR-26)
    termsPageUrl: TERMS_PATH,
    privacyPageUrl: PRIVACY_PATH,
  },
  elements: {
    card: { border: '1px solid rgb(255 255 255 / 12%)' },
    headerTitle: { fontFamily: FONT_DISPLAY, fontSize: '24px', letterSpacing: '-0.02em' },
    formButtonPrimary: { borderRadius: '999px' },
    footer: { background: DEEPER },
  },
};
