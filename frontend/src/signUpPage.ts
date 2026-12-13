// The sign-up page of an invitation: a person approved from the waitlist gets Clerk's email,
// whose link leads (Clerk Dashboard → Paths → Sign-up "/sign-up" on the application domain,
// docs/development.md) to /sign-up?__clerk_ticket=…. There the page shows Clerk's sign-up form
// in Lithuanian instead of the English Account Portal. The backend serves the page at this
// path too (backend/src/app.ts).
export const SIGN_UP_PATH = '/sign-up';

type Place = Pick<Location, 'pathname' | 'search' | 'hash'>;

export function onSignUpPath({ pathname }: Place): boolean {
  return pathname === SIGN_UP_PATH || pathname === `${SIGN_UP_PATH}/`;
}

// An invitation is open: Clerk's ticket is in the address, or the form is at a later step
// (its hash routing, e.g. #/continue). Without either, the form would only say that sign-up is
// closed, so the page shows the usual sign-in screen instead.
export function holdsInvitation(place: Place): boolean {
  return (
    onSignUpPath(place) &&
    (new URLSearchParams(place.search).has('__clerk_ticket') || place.hash.startsWith('#/'))
  );
}
