import { holdsInvitation, onSignUpPath } from './signUpPage';

function place(href: string) {
  const { pathname, search, hash } = new URL(href, 'https://vu.place');
  return { pathname, search, hash };
}

describe('the sign-up page of an invitation', () => {
  it.each(['/sign-up', '/sign-up/', '/sign-up?x=1'])('%s is the sign-up path', (href) => {
    expect(onSignUpPath(place(href))).toBe(true);
  });

  it.each(['/', '/sign-up/more', '/sign-upx', '/?__clerk_ticket=abc'])(
    '%s is not the sign-up path',
    (href) => {
      expect(onSignUpPath(place(href))).toBe(false);
    }
  );

  it.each([
    '/sign-up?__clerk_ticket=abc',
    '/sign-up?__clerk_status=sign_up&__clerk_ticket=abc',
    '/sign-up/?__clerk_ticket=abc',
    '/sign-up#/continue',
  ])('%s holds an invitation', (href) => {
    expect(holdsInvitation(place(href))).toBe(true);
  });

  it.each(['/sign-up', '/sign-up?__clerk_status=sign_up', '/sign-up#', '/?__clerk_ticket=abc'])(
    '%s holds none',
    (href) => {
      expect(holdsInvitation(place(href))).toBe(false);
    }
  );
});
