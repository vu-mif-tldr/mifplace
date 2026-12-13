import { existsSync, readFileSync } from 'node:fs';
import { clerkAppearance } from './clerkAppearance';

// Clerk takes plain colours, so clerkAppearance.ts repeats some of style.css: they must not drift
const style = readFileSync(new URL('./style.css', import.meta.url), 'utf8');
const token = (name: string) => style.match(new RegExp(`--${name}: (#[0-9a-f]{6});`))?.[1];

describe('clerkAppearance', () => {
  it('uses the colours of the page', () => {
    const { variables } = clerkAppearance;
    expect(variables.colorBackground).toBe(token('stage-deep'));
    expect(variables.colorPrimaryForeground).toBe(token('ink'));
    expect(variables.colorDanger).toBe(token('error'));
  });

  it('writes the titles in the display font of the page', () => {
    expect(style).toContain("--font-display: 'Space Grotesk'");
    expect(clerkAppearance.elements.headerTitle.fontFamily).toMatch(/^'Space Grotesk'/);
  });

  it('shows our logo, a file of the page', () => {
    const logo = clerkAppearance.options.logoImageUrl;
    expect(logo).toBe('/logo.svg');
    expect(existsSync(new URL(`../public${logo}`, import.meta.url))).toBe(true);
  });
});
