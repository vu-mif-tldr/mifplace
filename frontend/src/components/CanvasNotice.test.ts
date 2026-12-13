// @vitest-environment happy-dom
import { mount } from '@vue/test-utils';
import CanvasNotice, { NOTICE_MS } from './CanvasNotice.vue';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const text = (wrapper: ReturnType<typeof mount>) =>
  wrapper.find('.notice').exists() ? wrapper.get('.notice').text() : '';

describe('CanvasNotice', () => {
  it('says a refusal as an alert and lets taps through to the canvas', () => {
    const wrapper = mount(CanvasNotice, { props: { message: 'Nepavyko', alert: true } });
    expect(text(wrapper)).toBe('Nepavyko');
    expect(wrapper.get('.notice').attributes('role')).toBe('alert');
    expect(wrapper.get('.canvas-notice').attributes('aria-live')).toBe('polite');
  });

  it('says a note politely, without an alert', () => {
    const wrapper = mount(CanvasNotice, { props: { message: 'Buvo užrakinta', alert: false } });
    expect(wrapper.get('.notice').attributes('role')).toBeUndefined();
  });

  it('goes away by itself, and comes back when the same message is due again', async () => {
    const wrapper = mount(CanvasNotice, {
      props: { message: 'Buvo užrakinta', alert: false, stamp: '0,0' },
    });
    vi.advanceTimersByTime(NOTICE_MS - 1);
    await wrapper.vm.$nextTick();
    expect(text(wrapper)).toBe('Buvo užrakinta');
    vi.advanceTimersByTime(1);
    await wrapper.vm.$nextTick();
    expect(wrapper.find('.notice').exists()).toBe(false);

    await wrapper.setProps({ stamp: '0,1' });
    expect(text(wrapper)).toBe('Buvo užrakinta');
  });

  it('goes at once when the page clears it', async () => {
    const wrapper = mount(CanvasNotice, { props: { message: 'Nepavyko', alert: true } });
    await wrapper.setProps({ message: '' });
    expect(wrapper.find('.notice').exists()).toBe(false);
  });
});
