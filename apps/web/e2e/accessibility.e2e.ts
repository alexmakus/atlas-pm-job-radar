import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { state } from './setup.js';
import { sql } from './stack.js';

const RULES = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];

const roleAddress = (ext: string) =>
  `/roles/${sql(`select r.id from roles r join boards b on b.id = r.board_id
                 where b.token = 'zz-e2e-alder' and r.external_id = '${ext}'`)}`;

/** Both schemes in light and dark with axe, then no sideways scrolling at 320 px (WCAG 1.4.10). */
async function check(page: Page) {
  for (const scheme of ['colour', 'mono']) {
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await page.evaluate((name) => (document.documentElement.dataset.scheme = name), scheme);
      const { violations } = await new AxeBuilder({ page }).withTags(RULES).analyze();
      const found = violations.map(({ id, nodes }) => ({ id, at: nodes.map((n) => n.html) }));
      expect(found, `${scheme}, ${colorScheme}`).toEqual([]);
    }
  }
  const size = page.viewportSize();
  if (size && size.width < 900) {
    await page.setViewportSize({ width: 320, height: size.height });
    // The phone's screens are dialogs, which scroll inside.
    const tooWide = await page.evaluate(() =>
      [document.documentElement, ...document.querySelectorAll('dialog, dialog > *')]
        .filter((element) => element.scrollWidth > element.clientWidth)
        .map((element) => element.outerHTML.slice(0, 200)),
    );
    expect(tooWide).toEqual([]);
  }
}

test.describe('signed out', () => {
  test('sign-in', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
    await check(page);
  });

  test('sign-in with a dead link', async ({ page }) => {
    await page.goto('/#error=access_denied&error_code=otp_expired');
    await expect(page.getByRole('alert')).toBeVisible();
    await check(page);
  });

  test('check your email', async ({ page }) => {
    await page.route('**/auth/v1/otp*', (route) => route.fulfill({ json: {} }));
    await page.goto('/');
    await page.getByLabel('Email').fill('e2e-someone@example.com');
    await page.getByRole('button', { name: 'Email me a link' }).click();
    await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
    await check(page);
  });
});

test.describe('member', () => {
  test.use({ storageState: state('member') });

  const screens: Array<[name: string, address: () => string, shows: string | RegExp]> = [
    ['list', () => '/', '73 roles'],
    ['filtered list', () => '/?where=philly&workplace=hybrid&pay=150000', '1 role'],
    ['empty list', () => '/?q=zzznothing', '0 roles'],
    ['open role', () => roleAddress('payments'), 'Senior Product Manager, Payments'],
    ['flagged role', () => roleAddress('lending'), 'Director of Product, Lending'],
    ['closed role', () => roleAddress('cards'), 'This role has closed'],
    ['unknown role', () => '/roles/999999999', "We can't find this role"],
    ['account', () => '/account', 'Account'],
    ['dead request from an AI app', () => '/oauth/consent', "This request doesn't work any more"],
    ['unknown page', () => '/nothing-here', 'Page not found'],
    ['crawl status, refused', () => '/admin', 'Page not found'],
  ];
  for (const [name, address, shows] of screens) {
    test(name, async ({ page }) => {
      await page.goto(address());
      const heading = page.getByRole('heading', { name: shows, exact: true });
      await expect(heading.first()).toBeVisible();
      await check(page);
    });
  }

  test('list that failed to load', async ({ page }) => {
    await page.route('**/rpc/search_roles*', (route) => route.abort());
    await page.goto('/');
    await expect(page.getByRole('heading', { name: "We couldn't load roles" })).toBeVisible();
    await check(page);
  });

  test('an AI app asks to connect, and is connected', async ({ page }) => {
    const client = { id: 'c1', name: 'Example AI with a rather long name of its own' };
    await page.route('**/auth/v1/oauth/authorizations/*', (route) =>
      route.fulfill({
        json: { authorization_id: 'r1', redirect_uri: 'https://ai.example.com/back', client },
      }),
    );
    await page.goto('/oauth/consent?authorization_id=r1');
    await expect(page.getByRole('button', { name: 'Allow', exact: true })).toBeVisible();
    await check(page);

    await page.route('**/auth/v1/user/oauth/grants*', (route) =>
      route.fulfill({ json: [{ client, scopes: [], granted_at: '2026-12-01T12:00:00Z' }] }),
    );
    await page.goto('/account');
    await expect(page.getByRole('list', { name: 'Connected apps' })).toBeVisible();
    await check(page);
  });

  test('all filters', async ({ page, isMobile }) => {
    await page.goto('/?type=pm');
    if (isMobile) await page.getByRole('button', { name: 'Filters' }).click();
    await expect(page.getByLabel('Find a company')).toBeVisible();
    await check(page);
  });
});

test.describe('admin', () => {
  test.use({ storageState: state('admin') });

  test('crawl status', async ({ page }) => {
    await page.goto('/admin');
    await expect(page.getByRole('heading', { name: 'Recent nights' })).toBeVisible();
    await check(page);
  });
});
