import { expect, test } from '@playwright/test';
import { emailedLink, invite, signInLink, sql } from './stack.js';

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
  await page.goto(await emailedLink(email, 2));
  await expect(page.getByRole('heading', { name: '1 role' })).toBeVisible();
  await expect(page).toHaveURL('/?q=lending&level=director');

  // Each link works once.
  await page.evaluate(() => localStorage.clear());
  await page.goto(inviteLink);
  await expect(page.getByRole('alert')).toContainText('expired or was already used');
});

test('someone without an invite is refused (AUTH-1)', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Email').fill('e2e-stranger@example.com');
  await page.getByRole('button', { name: 'Email me a link' }).click();
  await expect(page.getByRole('alert')).toContainText("doesn't have an invite");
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

  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Email me a link' }).click();
  await expect(page.getByRole('alert')).toContainText("doesn't have an invite");
});
