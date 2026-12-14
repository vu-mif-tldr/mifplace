// @vitest-environment happy-dom
import { mount } from '@vue/test-utils';
import BrandMark from './BrandMark.vue';
import ConfirmButton from './ConfirmButton.vue';
import LiveStatus from './LiveStatus.vue';
import LoadState from './LoadState.vue';
import TopBar from './TopBar.vue';
import { texts } from '../texts';

vi.mock('@clerk/vue', () => ({
  Show: { props: ['when'], template: '<div :data-show="when"><slot /></div>' },
  UserButton: { template: '<div class="clerk-user-button" />' },
}));

describe('BrandMark', () => {
  it('shows the sign of the site and the name with its pixel, without the logo of the university', () => {
    const wrapper = mount(BrandMark);
    expect(wrapper.text()).toBe('VU/place');
    const logo = wrapper.get('img');
    // public/logo.svg, which Vite may inline as a data URL
    expect(logo.attributes('src')).toMatch(/^\/logo\.svg$|^data:image\/svg\+xml,/);
    // Decorative: the name next to it says the same
    expect(logo.attributes('alt')).toBe('');
    expect(wrapper.find('.cursor').attributes('aria-hidden')).toBe('true');
    expect(wrapper.find('img[src="/vu-logo.png"]').exists()).toBe(false);
  });
});

describe('LiveStatus', () => {
  it.each([
    ['connected', texts.live],
    ['connecting', texts.connecting],
    ['reconnecting', texts.reconnecting],
    ['polling', texts.polling],
  ] as const)('says %s in words', (state, label) => {
    const wrapper = mount(LiveStatus, { props: { state } });
    expect(wrapper.text()).toBe(label);
    expect(wrapper.classes()).toContain(state);
  });
});

describe('TopBar', () => {
  it('shows how many pages are open with a green light while connected', () => {
    const wrapper = mount(TopBar, {
      props: { liveState: 'connected', online: 7 },
    });
    const online = wrapper.get('.online');
    expect(online.text()).toBe('7');
    expect(online.find('svg').exists()).toBe(true);
    expect(online.find('.light').exists()).toBe(true);
    expect(wrapper.findComponent(LiveStatus).exists()).toBe(false);
  });

  it('says the state of the connection in words while it is not up', () => {
    const wrapper = mount(TopBar, { props: { liveState: 'reconnecting', online: null } });
    expect(wrapper.find('.online').exists()).toBe(false);
    expect(wrapper.getComponent(LiveStatus).props('state')).toBe('reconnecting');
  });

  it('renders the Clerk UserButton inside a signed-in Show guard', () => {
    const props = { liveState: 'connected' as const, online: 7 };
    const wrapper = mount(TopBar, { props });
    expect(wrapper.get('[data-show="signed-in"]').find('.clerk-user-button').exists()).toBe(true);
  });

  it('shows none of them without a connection', () => {
    const wrapper = mount(TopBar, { props: { liveState: null, online: null } });
    expect(wrapper.find('.online').exists()).toBe(false);
    expect(wrapper.findComponent(LiveStatus).exists()).toBe(false);
  });
});

describe('LoadState', () => {
  it('shows a spinner while loading', () => {
    const wrapper = mount(LoadState, { props: { failed: false } });
    expect(wrapper.find('.spinner').exists()).toBe(true);
    expect(wrapper.text()).toBe(texts.loading);
    expect(wrapper.find('button').exists()).toBe(false);
  });

  it('offers to try again when loading failed', async () => {
    const wrapper = mount(LoadState, { props: { failed: true } });
    expect(wrapper.text()).toContain(texts.loadFailed);
    await wrapper.get('button').trigger('click');
    expect(wrapper.emitted('retry')).toHaveLength(1);
  });
});

describe('ConfirmButton', () => {
  it('shows its label and reports a press', async () => {
    const wrapper = mount(ConfirmButton, { props: { label: 'Dėti', disabled: false } });
    expect(wrapper.text()).toBe('Dėti');
    await wrapper.trigger('click');
    expect(wrapper.emitted('press')).toHaveLength(1);
  });

  it('does nothing while disabled', async () => {
    const wrapper = mount(ConfirmButton, { props: { label: 'Dėti', disabled: true } });
    expect(wrapper.attributes('disabled')).toBeDefined();
    await wrapper.trigger('click');
    expect(wrapper.emitted('press')).toBeUndefined();
  });
});
