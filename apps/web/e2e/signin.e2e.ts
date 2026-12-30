import { expect, test, type Page } from '@playwright/test';
import { emailedLink, invite, mailCount, signInLink, sql } from './stack.js';

const SENT = 'has an invite, a sign-in link is on its way';

async function requestLink(page: Page, email: string) {
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Email me a link' }).click();
}

/** What the page says after a link was asked for, with the address taken out. */
async function answer(page: Page, email: string): Promise<string> {
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeFocused();
  await expect(page.getByRole('alert')).toHaveCount(0);
  const text = await page.getByRole('main').innerText();
  expect(text).toContain(SENT);
  return text.replace(email, '');
}

test('an invited member signs in by email, and signs out (AUTH-1, AUTH-2)', async ({ page }, {
  project,
}) => {
  const email = `e2e-invited-${project.name}@example.com`;

  await invite(email);
  const inviteLink = await emailedLink(email, 1);
  await page.goto(inviteLink);
  await expect(page.getByRole('heading', { name: '73 roles' })).toBeVisible();

  await page.reload();
  await expect(page.getByRole('heading', { name: '73 roles' })).toBeVisible();

  await page.getByRole('link', { name: 'Account' }).click();
  await expect(page.getByText(email)).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();

  // The next time, with a link asked for from an address with a search.
  await page.goto('/?q=lending&level=director');
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Email me a link' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeFocused();
  await expect(page.getByRole('main')).toContainText(SENT);
  await page.goto(await emailedLink(email, 2));
  await expect(page.getByRole('heading', { name: '1 role' })).toBeVisible();
  await expect(page).toHaveURL('/?q=lending&level=director');

  // Each link works once.
  await page.evaluate(() => localStorage.clear());
  await page.goto(inviteLink);
  await expect(page.getByRole('alert')).toContainText('expired or was already used');
});

test('someone without an invite gets no link, and the same answer as a member (AUTH-1)', async ({
  page,
}, { project }) => {
  const email = `e2e-stranger-${project.name}@example.com`;
  await page.goto('/');
  await requestLink(page, email);
  const stranger = await answer(page, email);
  expect(await mailCount(email)).toBe(0);

  // Invited, but the invite was never opened: no link either, and nothing to tell them apart.
  const invited = `e2e-unopened-${project.name}@example.com`;
  await invite(invited);
  await emailedLink(invited, 1);
  await page.getByRole('button', { name: 'Use a different email' }).click();
  await requestLink(page, invited);
  expect(await answer(page, invited)).toBe(stranger);
  expect(await mailCount(invited)).toBe(1);
});

test('a removed member is signed out and refused (AUTH-4)', async ({ page }, { project }) => {
  const email = `e2e-removed-${project.name}@example.com`;
  await page.goto(await signInLink(email));
  await expect(page.getByRole('heading', { name: '73 roles' })).toBeVisible();

  sql(`delete from auth.users where email = '${email}'`);
  // Instead of waiting up to an hour for the session's token to run out.
  await page.evaluate(() => {
    for (const [key, value] of Object.entries(localStorage)) {
      if (!key.endsWith('-auth-token')) continue;
      const session = JSON.parse(String(value)) as object;
      localStorage.setItem(key, JSON.stringify({ ...session, expires_at: 1 }));
    }
  });
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();

  await requestLink(page, email);
  await answer(page, email);
  expect(await mailCount(email)).toBe(0);
});
