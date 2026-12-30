import { expect, it } from 'vitest';
import { parseSiteHeaders, siteHeaders } from './headers.js';

const policyOf = (file: string) =>
  parseSiteHeaders(file).find(([name]) => name === 'Content-Security-Policy')?.[1];

it('lets the browser talk to our own Supabase project and no other', () => {
  expect(policyOf(siteHeaders('https://abc.supabase.co'))).toBe(
    "default-src 'self'; connect-src 'self' https://abc.supabase.co; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
  );
  expect(policyOf(siteHeaders(undefined))).toContain("connect-src 'self' https://*.supabase.co;");
});

it('sends the other headers with every file', () => {
  const file = siteHeaders('https://abc.supabase.co');
  expect(file.startsWith('/*\n  Content-Security-Policy: ')).toBe(true);
  expect(Object.fromEntries(parseSiteHeaders(file))).toMatchObject({
    'Strict-Transport-Security': 'max-age=31536000',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'X-Robots-Tag': 'noindex, nofollow',
  });
});

it('reads only the rules for every address', () => {
  const file = '/*\n  A: 1\n\n/assets/*\n  B: 2\n/*\n  C: x: y\n';
  expect(parseSiteHeaders(file)).toEqual([
    ['A', '1'],
    ['C', 'x: y'],
  ]);
});
