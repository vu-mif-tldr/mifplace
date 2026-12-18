// @vitest-environment happy-dom
import { ref } from 'vue';
import { flushPromises, mount } from '@vue/test-utils';
import AuthScreen from './AuthScreen.vue';
import { authError, legalTexts, authTexts as t } from '../texts';

const prepareVerification = vi.fn();
const attemptVerification = vi.fn();
const createEmailAddress = vi.fn();
const reload = vi.fn();
const openWaitlist = vi.fn();
// What Clerk loaded: the sign-up mode of the instance
const clerk = ref<Record<string, unknown> | null>(null);
function signUpMode(mode: string, key = '__internal_environment') {
  clerk.value = { openWaitlist, [key]: { userSettings: { signUp: { mode } } } };
}

const clerkUser = ref<{
  emailAddresses: Array<{
    emailAddress: string;
    verification?: { status?: string | null };
    prepareVerification: typeof prepareVerification;
    attemptVerification: typeof attemptVerification;
  }>;
  createEmailAddress: typeof createEmailAddress;
  reload: typeof reload;
} | null>(null);

vi.mock('@clerk/vue', () => ({
  useUser: () => ({ user: clerkUser }),
  useClerk: () => clerk,
  Show: {
    props: ['when'],
    template: '<div :data-show="when"><slot /></div>',
  },
  SignInButton: { template: '<div class="clerk-sign-in"><slot /></div>' },
  SignUpButton: { template: '<div class="clerk-sign-up-button"><slot /></div>' },
  UserButton: { template: '<div class="clerk-user-button" />' },
}));

beforeEach(() => {
  vi.clearAllMocks();
  prepareVerification.mockResolvedValue(undefined);
  attemptVerification.mockResolvedValue(undefined);
  reload.mockResolvedValue(undefined);
  createEmailAddress.mockImplementation(async ({ email }: { email: string }) => ({
    emailAddress: email,
    verification: { status: 'unverified' },
    prepareVerification,
    attemptVerification,
  }));
  clerk.value = { openWaitlist };
  clerkUser.value = {
    emailAddresses: [],
    createEmailAddress,
    reload,
  };
});

describe('AuthScreen', () => {
  it('renders branding, the Clerk sign-in and sign-up triggers when signed out', async () => {
    const wrapper = mount(AuthScreen);
    expect(wrapper.text()).toContain('VU/place');
    expect(wrapper.text()).toContain(t.about);
    expect(wrapper.get('h1').text()).toBe('VU/place');
    // The logo of the university at the bottom of the card, next to the disclaimer
    expect(wrapper.get('.credit img').attributes('alt')).toBe('Vilniaus universitetas');
    expect(wrapper.get('.credit .disclaimer').text()).toBe(t.disclaimer);
    expect(wrapper.get('.clerk-sign-in').text()).toBe(t.signIn);
    expect(wrapper.find('.clerk-user-button').exists()).toBe(false);

    // The rules and the privacy policy, open without signing in (FR-26)
    const legal = wrapper.findAll('nav.legal a');
    expect(legal.map((link) => [link.text(), link.attributes('href')])).toEqual([
      [legalTexts.terms, '/terms'],
      [legalTexts.privacy, '/privacy'],
    ]);

    // The sign-up mode is unknown here: Clerk's sign-up form, which follows the mode itself
    expect(wrapper.get('.clerk-sign-up-button button.secondary').text()).toBe(t.signUp);
  });

  describe('the second button follows the sign-up mode of the Clerk instance', () => {
    it("Open: Sign up opens Clerk's sign-up form", () => {
      signUpMode('public');
      const wrapper = mount(AuthScreen);
      expect(wrapper.get('.clerk-sign-up-button button.secondary').text()).toBe(t.signUp);
      expect(wrapper.findAll('button.secondary')).toHaveLength(1);
    });

    it.each(['__internal_environment', '__unstable__environment'])(
      "Waitlist (%s): Join the waitlist opens Clerk's waitlist",
      async (key) => {
        signUpMode('waitlist', key);
        const wrapper = mount(AuthScreen);
        expect(wrapper.find('.clerk-sign-up-button').exists()).toBe(false);
        const join = wrapper.get('button.secondary');
        expect(join.text()).toBe(t.joinWaitlist);
        await join.trigger('click');
        expect(openWaitlist).toHaveBeenCalledOnce();
      }
    );

    it('Invite-only: no second button, an invitation leads to /sign-up', () => {
      signUpMode('restricted');
      const wrapper = mount(AuthScreen);
      expect(wrapper.find('button.secondary').exists()).toBe(false);
      expect(wrapper.get('.clerk-sign-in').text()).toBe(t.signIn);
    });
  });

  it('renders a denial message and Clerk UserButton when banned', () => {
    const wrapper = mount(AuthScreen, { props: { deniedCode: 'banned' } });
    expect(wrapper.get('[role="alert"]').text()).toContain(authError('banned'));
    expect(wrapper.find('.clerk-user-button').exists()).toBe(true);
    expect(wrapper.find('input[type="email"]').exists()).toBe(false);

    // Where to ask for the block to be reviewed
    expect(wrapper.get('.contact').text()).toContain(t.bannedAppeal);
    const mail = wrapper.get('a.mail');
    expect(mail.attributes('href')).toBe('mailto:privacy@vu.place');
    expect(mail.text()).toBe('privacy@vu.place');
  });

  it('gives the contact address only to a blocked account', () => {
    const wrapper = mount(AuthScreen, { props: { deniedCode: 'internal' } });
    expect(wrapper.get('[role="alert"]').text()).toContain(authError('internal'));
    expect(wrapper.find('a.mail').exists()).toBe(false);
  });

  it('gates access on verifying a @vu.lt or @*.vu.lt email (rejecting non-VU and "+" emails)', async () => {
    const wrapper = mount(AuthScreen, { props: { deniedCode: 'email_not_allowed' } });
    expect(wrapper.get('h2').text()).toBe(t.vuEmailTitle);
    expect(wrapper.find('.clerk-user-button').exists()).toBe(true);

    // Non-VU email rejected client-side
    await wrapper.get('input[type="email"]').setValue('someone@gmail.com');
    await wrapper.get('form').trigger('submit');
    expect(wrapper.get('[role="alert"]').text()).toBe(t.vuEmailRequired);
    expect(createEmailAddress).not.toHaveBeenCalled();

    // "+" subaddress rejected client-side
    await wrapper.get('input[type="email"]').setValue('jonas+1@mif.stud.vu.lt');
    await wrapper.get('form').trigger('submit');
    expect(wrapper.get('[role="alert"]').text()).toBe(t.vuEmailRequired);
    expect(createEmailAddress).not.toHaveBeenCalled();

    // Valid VU subdomain sends OTP code via Clerk
    await wrapper.get('input[type="email"]').setValue('Jonas@MIF.stud.vu.lt');
    await wrapper.get('form').trigger('submit');
    await flushPromises();
    expect(createEmailAddress).toHaveBeenCalledWith({ email: 'jonas@mif.stud.vu.lt' });
    expect(prepareVerification).toHaveBeenCalledWith({ strategy: 'email_code' });

    // Entering the OTP code verifies the email and emits verified
    await wrapper.get('input[type="text"]').setValue('424242');
    await wrapper.get('form').trigger('submit');
    await flushPromises();
    expect(attemptVerification).toHaveBeenCalledWith({ code: '424242' });
    expect(reload).toHaveBeenCalled();
    expect(wrapper.emitted('verified')).toHaveLength(1);
  });
});
