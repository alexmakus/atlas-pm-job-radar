import { expect, test, type Page } from '@playwright/test';
import { state } from './setup.js';

test.use({ storageState: state('member') });

const total = (page: Page, text: string) =>
  expect(page.getByRole('heading', { level: 1, name: text, exact: true })).toBeVisible();
const rows = (page: Page) => page.getByRole('main').getByRole('listitem');

/** Opens the filter screen on a phone. On a computer the filters are always there. */
async function openFilters(page: Page, isMobile: boolean) {
  if (isMobile) await page.getByRole('button', { name: 'Filters' }).click();
}
async function closeFilters(page: Page, isMobile: boolean) {
  if (isMobile) await page.getByRole('button', { name: /^Show \d+ roles?$/ }).click();
}

test('the list shows open roles, newest first (SRCH-1)', async ({ page }) => {
  await page.goto('/');
  await total(page, '73 roles');
  await expect(rows(page)).toHaveCount(50);
  await expect(rows(page).first()).toContainText('Product Owner, Claims');

  await page.getByRole('button', { name: 'Show more roles' }).click();
  await expect(rows(page)).toHaveCount(73);
  await expect(rows(page).nth(50).getByRole('link')).toBeFocused();

  const payments = rows(page).filter({ hasText: 'Payments' });
  await expect(payments).toContainText('Alder Example Bank');
  await expect(payments).toContainText('Philadelphia, PA (hybrid)');
  await expect(payments).toContainText('$150');
});

test('keywords search title, company and description (SRCH-3)', async ({ page }) => {
  await page.goto('/');
  const box = page.getByRole('searchbox');
  await box.fill('paym');
  await total(page, '1 role');
  await expect(page).toHaveURL('/?q=paym');
  await box.fill('alder');
  await total(page, '3 roles');
  await box.fill('zzznothing');
  await total(page, '0 roles');
});

test('filters combine, and stay in the address (SRCH-2)', async ({ page, isMobile }) => {
  await page.goto('/');
  await total(page, '73 roles');
  await openFilters(page, isMobile);
  await page.getByLabel('Greater Philadelphia').check();
  await closeFilters(page, isMobile);
  await page.getByRole('button', { name: /^\d+ Hybrid$/ }).click();
  await total(page, '1 role');
  await expect(page.getByText("1 more role matches but doesn't state a workplace.")).toBeVisible();
  await expect(page).toHaveURL('/?where=philly&workplace=hybrid');

  await page.reload();
  await total(page, '1 role');
  await page.getByRole('button', { name: 'Include it' }).click();
  await total(page, '2 roles');
  await page.goBack();
  await total(page, '1 role');
  await page.getByRole('button', { name: 'Clear all' }).click();
  await total(page, '73 roles');
});

test('each filter option says how many roles it gives (WEB-12)', async ({ page, isMobile }) => {
  await page.goto('/?company=zz-e2e-alder');
  await total(page, '3 roles');
  await openFilters(page, isMobile);
  const option = (name: string) => page.getByRole('checkbox', { name, exact: true });
  await expect(option('Director')).toHaveAccessibleDescription('1 role');
  await expect(option('VP')).toHaveAccessibleDescription('0 roles');
  await expect(option('Greater Philadelphia')).toHaveAccessibleDescription('3 roles');
  await option('Director').check();
  // A level doesn't change the numbers of the other levels.
  await expect(option('Greater Philadelphia')).toHaveAccessibleDescription('1 role');
  await expect(option('Senior')).toHaveAccessibleDescription('1 role');
});

test('pay is compared with similar roles (WEB-15)', async ({ page }) => {
  await page.goto('/?q=%22Team%205%22');
  await page.getByRole('link', { name: 'Product Manager, Team 5', exact: true }).click();
  await expect(page.getByText('About the same as similar roles')).toBeVisible();
  await expect(
    page.getByText(/^69 other PM roles post pay\. Their median is \$130k/),
  ).toBeVisible();
});

test('the pay slider works by keyboard (SRCH-2)', async ({ page, isMobile }) => {
  await page.goto('/?company=zz-e2e-alder');
  await total(page, '3 roles');
  await openFilters(page, isMobile);
  const slider = page.getByRole('slider', { name: 'Lowest pay' });
  await slider.focus();
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight');
  await expect(slider).toHaveAttribute('aria-valuetext', '$175k or more');
  await expect(page).toHaveURL('/?company=zz-e2e-alder&pay=175000');
  await page.goBack();
  await expect(page).toHaveURL('/?company=zz-e2e-alder');
});

test('the colour scheme is remembered in this browser (WEB-23)', async ({ page }) => {
  const scheme = () => page.evaluate(() => document.documentElement.dataset.scheme);
  await page.goto('/account');
  const choice = page.getByRole('main').getByRole('radio', { name: 'Mono' });
  await expect(choice).not.toBeChecked();
  expect(await scheme()).toBe('colour');
  await choice.check();
  expect(await scheme()).toBe('mono');
  await page.reload();
  await expect(choice).toBeChecked();
  expect(await scheme()).toBe('mono');
});

for (const [name, address, count] of [
  ['level', 'level=director', '1 role'],
  ['role type', 'type=po', '1 role'],
  ['company', 'company=zz-e2e-alder', '3 roles'],
  ['state', 'where=NY', '70 roles'],
  ['pay floor', 'pay=175000&nopay=hide', '2 roles'],
  ['posted within', 'posted=7&company=zz-e2e-alder', '2 roles'],
  ['ghost jobs', 'ghosts=hide&company=zz-e2e-alder', '2 roles'],
] as const) {
  test(`a bookmarked ${name} filter works (SRCH-2)`, async ({ page }) => {
    await page.goto(`/?${address}`);
    await total(page, count);
  });
}

test('a role opens with its details and the employer link (SRCH-4)', async ({ page, isMobile }) => {
  await page.goto('/?company=zz-e2e-alder');
  const link = page.getByRole('link', { name: 'Senior Product Manager, Payments' });
  // By keyboard, as someone who can't use a mouse would.
  await link.focus();
  await page.keyboard.press('Enter');
  const role = page.getByRole(isMobile ? 'dialog' : 'region', { name: 'Role details' });
  await expect(role.getByRole('heading', { level: 2 })).toBeFocused();
  await expect(role).toContainText('Philadelphia, PA (Philadelphia County)');
  await expect(role.getByRole('link', { name: /View posting/ })).toHaveAttribute(
    'href',
    'https://jobs.example.com/payments',
  );
  await expect(role.locator('b')).toHaveCount(0);

  await page.reload();
  await expect(role).toContainText('Flagged at 90 days');
  await role.getByRole('button', { name: isMobile ? 'Results' : 'Close role' }).click();
  await expect(role).toBeHidden();
  await expect(page).toHaveURL('/?company=zz-e2e-alder');
});

test('one click shows what is new since the last visit (SRCH-8)', async ({ page }) => {
  const day = 24 * 60 * 60 * 1000;
  await page.addInitScript(
    (active) => localStorage.setItem('radar.visit', JSON.stringify({ active, since: null })),
    Date.now() - day,
  );
  await page.goto('/?company=zz-e2e-alder');
  await total(page, '3 roles');
  await page.getByRole('button', { name: /^New since/ }).click();
  await total(page, '1 role');
  await expect(rows(page).filter({ hasText: 'Claims' })).toBeVisible();
});
