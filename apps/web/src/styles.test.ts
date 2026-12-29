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

// Text on background, and the least contrast WCAG AA allows.
const PAIRS: Array<[string, string, number]> = [
  ...['ground', 'card', 'soft'].flatMap((bg): Array<[string, string, number]> => [
    ['ink', bg, 4.5],
    ['muted', bg, 4.5],
    ['accent', bg, 4.5],
  ]),
  ['on-accent', 'accent', 4.5],
  ['warn', 'warn-soft', 4.5],
  ['warn', 'card', 4.5],
  // Edges of inputs and buttons.
  ['field', 'card', 3],
];

const [light = '', dark = ''] = css.split('prefers-color-scheme: dark');

describe.each([
  ['light', colours(light)],
  ['dark', colours(dark)],
])('%s theme', (_name, theme) => {
  it.each(PAIRS)('%s on %s is at least %d:1', (fg, bg, least) => {
    expect(contrast(theme[fg] ?? '', theme[bg] ?? '')).toBeGreaterThanOrEqual(least);
  });
});

it('gives every colour a value in both themes', () => {
  expect(Object.keys(colours(dark)).sort()).toEqual(Object.keys(colours(light)).sort());
});
