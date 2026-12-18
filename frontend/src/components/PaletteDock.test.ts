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

  it('shows no hint, no error and no bar: the button and the canvas say it', () => {
    const wrapper = dock();
    expect(wrapper.find('.status').exists()).toBe(false);
    expect(wrapper.find('.progress').exists()).toBe(false);
  });

  it('passes the label and the state on to the button and reports a place', async () => {
    const disabled = dock({ canPlace: false });
    expect(disabled.getComponent(ConfirmButton).props()).toEqual({
      label: 'Place',
      disabled: true,
      progress: null,
      arrow: true,
    });

    const enabled = dock();
    await enabled.getComponent(ConfirmButton).trigger('click');
    expect(enabled.emitted('place')).toHaveLength(1);
  });

  it('shows the arrow on the button only once a cell is picked', () => {
    expect(dock().find('.confirm .arrow').exists()).toBe(true);
    expect(dock({ cellSelected: false, canPlace: false }).find('.confirm .arrow').exists()).toBe(
      false
    );
  });

  it('fills the button from where the cooldown is, and leaves it empty without one', async () => {
    expect(dock().find('.fill').exists()).toBe(false);

    const run = { id: 1, fromPercent: 25, durationMs: 45_000 };
    const wrapper = dock({ cooldown: run, canPlace: false });
    expect(wrapper.getComponent(ConfirmButton).props('progress')).toEqual(run);
    const fill = wrapper.get('.place .fill');
    expect(fill.attributes('style')).toContain('--from: 25%');
    expect(fill.attributes('style')).toContain('animation-duration: 45000ms');
    expect(fill.attributes('aria-hidden')).toBe('true');

    // A new state restarts the animation: a new element
    await wrapper.setProps({ cooldown: { id: 2, fromPercent: 30, durationMs: 42_000 } });
    expect(wrapper.get('.place .fill').element).not.toBe(fill.element);
  });

  it('says the start and the end of the cooldown politely to screen readers', () => {
    const region = dock({ announcement: 'Jau gali dėti kitą pikselį.' }).get('.announcement');
    expect(region.attributes('aria-live')).toBe('polite');
    expect(region.text()).toBe('Jau gali dėti kitą pikselį.');
  });

  it('opens the History mode from the button beside the place button', async () => {
    const wrapper = dock({ canOpenHistory: true });
    const button = wrapper.get('.actions button.history');
    expect(button.attributes('aria-label')).toBe('Žiūrėti drobės istoriją');
    await button.trigger('click');
    expect(wrapper.emitted('history')).toHaveLength(1);
    expect(wrapper.emitted('place')).toBeUndefined();
  });

  it('has no History button for those who may not open it', () => {
    expect(dock().find('button.history').exists()).toBe(false);
  });
});
