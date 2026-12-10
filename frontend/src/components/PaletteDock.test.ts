// @vitest-environment happy-dom
import { mount } from '@vue/test-utils';
import PaletteDock from './PaletteDock.vue';
import ConfirmButton from './ConfirmButton.vue';

// Ids with a gap on purpose: the dock must use ids, not positions in the list
const palette = [
  { id: 2, color: '#00A2E8' },
  { id: 7, color: '#123ABC' },
];

function dock(props: Partial<InstanceType<typeof PaletteDock>['$props']> = {}) {
  return mount(PaletteDock, {
    props: {
      palette,
      selectedId: 7,
      hint: 'Pick a cell',
      hintsToFit: ['Short', 'The longest hint of all'],
      error: '',
      placeLabel: 'Place',
      canPlace: true,
      cooldown: null,
      announcement: '',
      ...props,
    },
  });
}

describe('PaletteDock', () => {
  it('shows one swatch per colour, named in its tooltip, with the selected one marked', () => {
    const swatches = dock().findAll('.swatch');
    expect(swatches.map((s) => s.attributes('title'))).toEqual(['Žydra', '#123ABC']);
    expect(swatches.map((s) => s.classes().includes('selected'))).toEqual([false, true]);
    // A check mark on the selected one only
    expect(swatches.map((s) => s.find('svg').exists())).toEqual([false, true]);
  });

  it('reports the colour that was clicked', async () => {
    const wrapper = dock();
    await wrapper.findAll('.swatch')[0].trigger('click');
    expect(wrapper.emitted('select')).toEqual([[palette[0]]]);
  });

  it('shows the hint, or the error instead of it', () => {
    expect(dock().text()).toContain('Pick a cell');
    const failed = dock({ error: 'Failed' });
    expect(failed.get('.error').text()).toBe('Failed');
    expect(failed.text()).not.toContain('Pick a cell');
  });

  it('keeps the height of the longest hints under the hint, hidden from everyone', () => {
    for (const wrapper of [dock(), dock({ error: 'Failed' })]) {
      const reserves = wrapper.findAll('.reserve');
      expect(reserves.map((r) => r.text())).toEqual(['Short', 'The longest hint of all']);
      expect(reserves.map((r) => r.attributes('aria-hidden'))).toEqual(['true', 'true']);
    }
  });

  it('passes the label and the state on to the button and reports a place', async () => {
    const disabled = dock({ canPlace: false });
    expect(disabled.getComponent(ConfirmButton).props()).toEqual({
      label: 'Place',
      disabled: true,
    });

    const enabled = dock();
    await enabled.getComponent(ConfirmButton).trigger('click');
    expect(enabled.emitted('place')).toHaveLength(1);
  });

  it('fills the bar from where the cooldown is, and keeps it full without one', async () => {
    const free = dock();
    expect(free.get('.fill').classes()).not.toContain('running');

    const wrapper = dock({ cooldown: { id: 1, fromPercent: 25, durationMs: 45_000 } });
    const fill = wrapper.get('.fill');
    expect(fill.classes()).toContain('running');
    expect(fill.attributes('style')).toContain('--from: 25%');
    expect(fill.attributes('style')).toContain('animation-duration: 45000ms');

    // A new state restarts the animation: a new element
    await wrapper.setProps({ cooldown: { id: 2, fromPercent: 30, durationMs: 42_000 } });
    expect(wrapper.get('.fill').element).not.toBe(fill.element);
  });

  it('says the start and the end of the cooldown politely to screen readers', () => {
    const region = dock({ announcement: 'Jau gali dėti kitą pikselį.' }).get('.announcement');
    expect(region.attributes('aria-live')).toBe('polite');
    expect(region.text()).toBe('Jau gali dėti kitą pikselį.');
  });
});
