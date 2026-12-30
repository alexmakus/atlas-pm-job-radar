import { chromium, expect, test } from '@playwright/test';
import lighthouse from 'lighthouse';
import { readFileSync } from 'node:fs';
import { state } from './setup.js';

const PORT = 9333;
const RUNS = 5;

/** The M3 exit criterion. Lighthouse's own defaults: a mid-range phone on slow 4G. */
test('the list page scores 85 or more for performance on a phone', async ({ baseURL }) => {
  const url = `${baseURL}/`;
  // Lighthouse opens its own tab, which only shares a session with a persistent context.
  const context = await chromium.launchPersistentContext('', {
    channel: 'chrome',
    args: [`--remote-debugging-port=${PORT}`],
  });
  const saved = JSON.parse(readFileSync(state('member'), 'utf8')) as {
    origins: Array<{ localStorage: Array<{ name: string; value: string }> }>;
  };
  const page = await context.newPage();
  await page.goto(url);
  await page.evaluate((items) => {
    for (const { name, value } of items) localStorage.setItem(name, value);
  }, saved.origins[0]?.localStorage ?? []);
  await page.reload();
  await expect(page.getByRole('heading', { name: '73 roles' })).toBeVisible();
  const browser = await context.newCDPSession(page);
  await page.goto('about:blank');

  const scores: number[] = [];
  for (let run = 0; run < RUNS; run++) {
    // A first visit. Lighthouse would clear the cache itself, but with it the session.
    await browser.send('Network.clearBrowserCache');
    const result = await lighthouse(url, {
      port: PORT,
      disableStorageReset: true,
      onlyCategories: ['performance', 'accessibility', 'best-practices'],
      logLevel: 'error',
    });
    if (!result) throw new Error('Lighthouse gave no result');
    const { categories, audits } = result.lhr;
    const score = (id: string) => Math.round((categories[id]?.score ?? 0) * 100);
    const shown = (id: string) => audits[id]?.displayValue;
    expect(audits['total-byte-weight']?.numericValue, 'files came from the cache').toBeGreaterThan(
      100_000,
    );
    scores.push(score('performance'));
    console.log(
      `performance ${score('performance')}, accessibility ${score('accessibility')}, best practices ${score('best-practices')};`,
      `first paint ${shown('first-contentful-paint')}, largest paint ${shown('largest-contentful-paint')},`,
      `blocked ${shown('total-blocking-time')}, layout shift ${shown('cumulative-layout-shift')}, ${shown('total-byte-weight')}`,
    );
  }
  await context.close();
  scores.sort((a, b) => a - b);
  expect(scores[Math.floor(RUNS / 2)]).toBeGreaterThanOrEqual(85);
});
