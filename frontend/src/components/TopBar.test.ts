// @vitest-environment happy-dom
import { mount } from '@vue/test-utils';
import PixelStrip from './PixelStrip.vue';
import TopBar from './TopBar.vue';
import { legalTexts } from '../texts';

// The account menu with its custom links: each link as an <a>, its icon slot inside
vi.mock('@clerk/vue', () => ({
  Show: { props: ['when'], template: '<div :data-show="when"><slot /></div>' },
  UserButton: Object.assign(
    { template: '<div class="clerk-user-button"><slot /></div>' },
    {
      MenuItems: { template: '<div class="clerk-menu-items"><slot /></div>' },
      Link: {
        props: ['label', 'href'],
        template:
          '<a class="clerk-menu-link" :href="href">{{ label }}<slot name="labelIcon" /></a>',
      },
    }
  ),
}));

// happy-dom measures nothing: the boxes are stubbed per class, and the ResizeObserver calls
// back when the test says so
const observers: Array<() => void> = [];
const boxes: Record<string, [number, number, number, number]> = {
  'top-bar': [0, 0, 360, 64],
  start: [16, 22, 160, 58],
  end: [212, 22, 344, 58],
};

beforeEach(() => {
  observers.length = 0;
  vi.stubGlobal(
    'ResizeObserver',
    class {
      // The strip reads the width from the entry; the bar measures the boxes itself
      constructor(callback: (entries: { contentRect: { width: number } }[]) => void) {
        observers.push(() => callback([{ contentRect: { width: 360 } }]));
      }
      observe() {}
      disconnect() {}
    }
  );
  vi.spyOn(window.HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement
  ) {
    const [left, top, right, bottom] = boxes[this.classList[0]] ?? [0, 0, 0, 0];
    return { left, top, right, bottom, width: right - left, height: bottom - top } as DOMRect;
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('TopBar', () => {
  it('gives the strip both sides as holes, each reaching out to its edge of the bar', async () => {
    const wrapper = mount(TopBar, { props: { liveState: 'connected', online: 7 } });
    observers.forEach((call) => call());
    await wrapper.vm.$nextTick();
    expect(wrapper.getComponent(PixelStrip).props('holes')).toEqual([
      { left: 0, top: 22, right: 160, bottom: 58 },
      { left: 212, top: 22, right: 360, bottom: 58 },
    ]);
  });

  it('links the rules and the privacy policy from the account menu (FR-26)', () => {
    const wrapper = mount(TopBar, { props: { liveState: 'connected', online: 7 } });
    const links = wrapper.findAll('.clerk-menu-items .clerk-menu-link');
    expect(links.map((link) => [link.text(), link.attributes('href')])).toEqual([
      [legalTexts.terms, '/terms'],
      [legalTexts.privacy, '/privacy'],
    ]);
    // Clerk shows a custom link only with an icon
    for (const link of links) expect(link.find('svg').exists()).toBe(true);
  });

  it('leaves out a side with nothing in it yet', async () => {
    boxes.end = [344, 22, 344, 58];
    const wrapper = mount(TopBar, { props: { liveState: null, online: null } });
    observers.forEach((call) => call());
    await wrapper.vm.$nextTick();
    expect(wrapper.getComponent(PixelStrip).props('holes')).toHaveLength(1);
    boxes.end = [212, 22, 344, 58];
  });
});
