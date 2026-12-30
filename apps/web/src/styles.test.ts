// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('./styles.css', import.meta.url), 'utf8');

function colours(block: string): Record<string, string> {
  return Object.fromEntries(
    [...block.matchAll(/--color-([a-z-]+): (#[0-9a-f]{6});/g)].map((m) => [m[1], m[2]]),
  );
}

function luminance(hex: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [low = 0, high = 0] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}

const WORKPLACES = ['remote', 'hybrid', 'onsite', 'unstated'];

// Text on background, and the least contrast WCAG AA allows.
const PAIRS: Array<[string, string, number]> = [
  ...['ground', 'soft'].flatMap((bg): Array<[string, string, number]> => [
    ['ink', bg, 4.5],
    ['muted', bg, 4.5],
    // Focus rings.
    ['focus', bg, 3],
  ]),
  ['on-ink', 'ink', 4.5],
  ['on-brand', 'brand', 4.5],
  ['warn', 'warn-soft', 4.5],
  ['warn', 'ground', 4.5],
  // Edges of inputs, buttons and dashed tags.
  ['field', 'ground', 3],
  ['field', 'soft', 3],
  ...WORKPLACES.map((name): [string, string, number] => [`on-${name}`, name, 4.5]),
];

/** The colours in the block after a comment such as "Mono, dark". */
function block(name: string): Record<string, string> {
  const after = css.split(`/* ${name} */`)[1];
  if (!after) throw new Error(`No block for ${name}`);
  return colours(after.slice(0, after.indexOf('}')));
}

// Each block only holds what differs from the ones before it, as the browser applies them.
const colour = block('Colour, light');
const mono = { ...colour, ...block('Mono, light') };
const colourDark = { ...colour, ...block('Colour, dark') };
const monoDark = { ...colourDark, ...block('Mono, light'), ...block('Mono, dark') };
const THEMES = { colour, mono, 'colour, dark': colourDark, 'mono, dark': monoDark };

describe.each(Object.entries(THEMES))('%s', (_name, theme) => {
  it.each(PAIRS)('%s on %s is at least %d:1', (fg, bg, least) => {
    expect(contrast(theme[fg] ?? '', theme[bg] ?? '')).toBeGreaterThanOrEqual(least);
  });
});

it('gives every colour a value for dark, and both kinds of Mono the same ones', () => {
  const names = (theme: Record<string, string>) => Object.keys(theme).sort();
  expect(names(block('Colour, dark'))).toEqual(names(colour));
  expect(names(block('Mono, dark'))).toEqual(names(block('Mono, light')));
});

describe.each([
  ['light', mono],
  ['dark', monoDark],
])('mono, %s', (_name, theme) => {
  it('has only greys', () => {
    for (const [name, hex] of Object.entries(theme)) {
      const parts = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
      expect(Math.max(...parts) - Math.min(...parts), name).toBeLessThanOrEqual(12);
    }
  });

  it('keeps the workplaces apart', () => {
    for (const [i, a] of WORKPLACES.entries()) {
      for (const b of WORKPLACES.slice(i + 1)) {
        expect(contrast(theme[a] ?? '', theme[b] ?? ''), `${a} and ${b}`).toBeGreaterThan(1.8);
      }
    }
  });
});
