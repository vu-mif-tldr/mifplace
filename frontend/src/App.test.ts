// @vitest-environment happy-dom
import { ref } from 'vue';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import App from './App.vue';
import CanvasPage from './CanvasPage.vue';
import { getSession, setTokenGetter } from './auth';
import AuthScreen from './components/AuthScreen.vue';
import LoadState from './components/LoadState.vue';
import SignUpScreen from './components/SignUpScreen.vue';

const isLoaded = ref(true);
const isSignedIn = ref(false);
const getToken = ref(vi.fn(async () => 'test-clerk-token'));

vi.mock('@clerk/vue', () => ({
  useAuth: () => ({ isLoaded, isSignedIn, getToken }),
  useUser: () => ({ user: ref(null) }),
  useClerk: () => ref(null),
  Show: {
    props: ['when'],
    template: '<slot />',
  },
  SignInButton: { template: '<div class="clerk-sign-in"><slot /></div>' },
  SignUpButton: { template: '<div class="clerk-sign-up-button"><slot /></div>' },
  UserButton: { template: '<div class="clerk-user-button" />' },
  SignUp: { template: '<div class="clerk-sign-up" />' },
}));

vi.mock('./auth', () => ({
  getSession: vi.fn(),
  setTokenGetter: vi.fn(),
}));

const user = { email: 'ona@mif.stud.vu.lt', role: 'user' as const };

let mounted: VueWrapper | undefined;

beforeEach(() => {
  isLoaded.value = true;
  isSignedIn.value = false;
  vi.mocked(getSession).mockResolvedValue('anonymous');
});

afterEach(() => {
  window.history.replaceState(null, '', '/');
  mounted?.unmount();
  mounted = undefined;
  vi.clearAllMocks();
});

async function page() {
  mounted = mount(App, { global: { stubs: { CanvasPage: true } } });
  await flushPromises();
  return mounted;
}

describe('App', () => {
  it('shows LoadState while Clerk is still loading', async () => {
    isLoaded.value = false;
    const wrapper = await page();
    expect(wrapper.getComponent(LoadState).props('failed')).toBe(false);
    expect(wrapper.findComponent(AuthScreen).exists()).toBe(false);
    expect(wrapper.findComponent(CanvasPage).exists()).toBe(false);
  });

  it('shows AuthScreen to a signed-out visitor', async () => {
    const wrapper = await page();
    expect(wrapper.findComponent(AuthScreen).exists()).toBe(true);
    expect(wrapper.findComponent(CanvasPage).exists()).toBe(false);
    expect(setTokenGetter).toHaveBeenCalledWith(expect.any(Function));
  });

  it('loads backend session and shows CanvasPage once signed in via Clerk', async () => {
    isSignedIn.value = true;
    vi.mocked(getSession).mockResolvedValue(user);
    const wrapper = await page();
    const canvas = wrapper.getComponent(CanvasPage);
    expect(canvas.props('user')).toEqual(user);
    expect(wrapper.findComponent(AuthScreen).exists()).toBe(false);

    // Signing out via Clerk returns immediately to AuthScreen
    isSignedIn.value = false;
    await flushPromises();
    expect(wrapper.findComponent(CanvasPage).exists()).toBe(false);
    expect(wrapper.findComponent(AuthScreen).exists()).toBe(true);
  });

  it('shows the VU email verification gate and unlocks CanvasPage once verified', async () => {
    isSignedIn.value = true;
    vi.mocked(getSession)
      .mockResolvedValueOnce({ denied: 'email_not_allowed' })
      .mockResolvedValueOnce(user);
    const wrapper = await page();
    expect(wrapper.findComponent(CanvasPage).exists()).toBe(false);
    const screen = wrapper.getComponent(AuthScreen);
    expect(screen.props('deniedCode')).toBe('email_not_allowed');

    screen.vm.$emit('verified');
    await flushPromises();
    expect(wrapper.getComponent(CanvasPage).props('user')).toEqual(user);
  });

  it('offers to retry when backend session lookup fails', async () => {
    isSignedIn.value = true;
    vi.mocked(getSession).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(user);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const wrapper = await page();
    expect(wrapper.getComponent(LoadState).props('failed')).toBe(true);

    wrapper.getComponent(LoadState).vm.$emit('retry');
    await flushPromises();
    expect(wrapper.getComponent(CanvasPage).props('user')).toEqual(user);
  });

  it('re-checks session when CanvasPage reports signedOut', async () => {
    isSignedIn.value = true;
    vi.mocked(getSession).mockResolvedValueOnce(user).mockResolvedValueOnce({ denied: 'banned' });
    const wrapper = await page();
    wrapper.getComponent(CanvasPage).vm.$emit('signedOut');
    await flushPromises();
    expect(wrapper.findComponent(CanvasPage).exists()).toBe(false);
    expect(wrapper.getComponent(AuthScreen).props('deniedCode')).toBe('banned');
  });

  describe('at /sign-up, where an invitation leads', () => {
    it("shows Clerk's sign-up form with the ticket of an invitation", async () => {
      window.history.replaceState(null, '', '/sign-up?__clerk_ticket=abc');
      const wrapper = await page();
      expect(wrapper.findComponent(SignUpScreen).exists()).toBe(true);
      expect(wrapper.find('.clerk-sign-up').exists()).toBe(true);
      expect(wrapper.findComponent(AuthScreen).exists()).toBe(false);
      expect(window.location.pathname).toBe('/sign-up');
    });

    it('shows the sign-in screen at / without a ticket', async () => {
      window.history.replaceState(null, '', '/sign-up');
      const wrapper = await page();
      expect(wrapper.findComponent(SignUpScreen).exists()).toBe(false);
      expect(wrapper.findComponent(AuthScreen).exists()).toBe(true);
      expect(window.location.pathname).toBe('/');
    });

    it('goes to the canvas at / once the account is made and signed in', async () => {
      window.history.replaceState(null, '', '/sign-up?__clerk_ticket=abc');
      vi.mocked(getSession).mockResolvedValue(user);
      const wrapper = await page();
      expect(wrapper.findComponent(SignUpScreen).exists()).toBe(true);

      isSignedIn.value = true;
      await flushPromises();
      expect(wrapper.findComponent(SignUpScreen).exists()).toBe(false);
      expect(wrapper.getComponent(CanvasPage).props('user')).toEqual(user);
      expect(window.location.pathname + window.location.search).toBe('/');

      // Signing out later shows the sign-in screen, not the form again
      isSignedIn.value = false;
      await flushPromises();
      expect(wrapper.findComponent(AuthScreen).exists()).toBe(true);
    });

    it('leaves the ticket alone at / (not the sign-up path)', async () => {
      window.history.replaceState(null, '', '/?__clerk_ticket=abc');
      const wrapper = await page();
      expect(wrapper.findComponent(AuthScreen).exists()).toBe(true);
      expect(window.location.search).toBe('?__clerk_ticket=abc');
    });
  });
});
