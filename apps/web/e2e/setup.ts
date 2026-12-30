import { chromium, type FullConfig } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { cleanUp, signInLink, sql } from './stack.js';

export const state = (who: 'member' | 'admin') =>
  new URL(`../test-results/${who}.json`, import.meta.url).pathname.replaceAll('%20', ' ');

export default async function setup(config: FullConfig) {
  await cleanUp();
  if (sql('select (select count(*) from roles) + (select count(*) from crawl_runs)') !== '0') {
    throw new Error(
      'The local database already holds roles or crawl runs. The tests need it empty.',
    );
  }
  sql(readFileSync(new URL('seed.sql', import.meta.url), 'utf8'));

  const { baseURL, channel } = config.projects[0]?.use ?? {};
  const browser = await chromium.launch({ ...(channel && { channel }) });
  for (const who of ['member', 'admin'] as const) {
    const page = await browser.newPage({ ...(baseURL && { baseURL }) });
    await page.goto(await signInLink(`e2e-${who}@example.com`));
    await page.getByRole('link', { name: 'Account' }).waitFor();
    await page.context().storageState({ path: state(who) });
  }
  await browser.close();
  sql(`update public.members set role = 'admin'
       where user_id = (select id from auth.users where email = 'e2e-admin@example.com')`);
  return cleanUp;
}
