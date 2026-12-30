import { expect, it } from 'vitest';
import { webLink } from './links.js';

it('only links to web addresses', () => {
  expect(webLink('https://jobs.example/1')).toBe('https://jobs.example/1');
  expect(webLink('javascript:alert(1)')).toBeNull();
  expect(webLink('not an address')).toBeNull();
});
