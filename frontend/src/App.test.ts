// @vitest-environment happy-dom
import { ref } from 'vue';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import App from './App.vue';
import CanvasPage from './CanvasPage.vue';
import { getSession, setTokenGetter } from './auth';
import AuthScreen from './components/AuthScreen.vue';
import LoadState from './components/LoadState.vue';

const isLoaded = ref(true);
const isSignedIn = ref(false);
const getToken = ref(vi.fn(async () => 'test-clerk-token'));

vi.mock('@clerk/vue', () => ({
  useAuth: () => ({ isLoaded, isSignedIn, getToken }),
  useUser: () => ({ user: ref(null) }),
  Show: {
    props: ['when'],
    template: '<slot />',
  },
  SignInButton: { template: '<div class="clerk-sign-in"><slot /></div>' },
  SignUpButton: { template: '<div class="clerk-sign-up"><slot /></div>' },
  UserButton: { template: '<div class="clerk-user-button" />' },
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
});
