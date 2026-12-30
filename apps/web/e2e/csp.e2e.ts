import { expect, test } from '@playwright/test';
import { signInLink, stack } from './stack.js';

/**
 * The site under the content security policy the live site sends. `vite preview` sends the
 * built `_headers` (vite.config.ts), so every test here runs under it; this one fails by name
 * when the policy stops something the site needs.
 */
test('signing in, the list and a role work under the content security policy', async ({ page }, {
  project,
}) => {
  const refused: string[] = [];
  await page.exposeFunction('refusedByPolicy', (what: string) => void refused.push(what));
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (event) => {
      const report = `${event.violatedDirective} refused ${event.blockedURI}`;
      void (window as unknown as { refusedByPolicy(what: string): void }).refusedByPolicy(report);
    });
  });
  page.on('console', (message) => {
    if (/content security policy/i.test(message.text())) refused.push(message.text());
  });

  // Not a test of nothing: the page really comes with the policy, for this Supabase only.
  const response = await page.goto('/');
  const policy = (await response?.headerValue('content-security-policy')) ?? '';
  expect(policy).toContain(`connect-src 'self' ${new URL(stack.API_URL).origin};`);
  expect(policy).not.toContain('*');
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();

  await page.goto(await signInLink(`e2e-policy-${project.name}@example.com`));
  await expect(page.getByRole('heading', { name: '73 roles' })).toBeVisible();
  await page.goto('/?q=%22Team%205%22');
  await page.getByRole('link', { name: 'Product Manager, Team 5', exact: true }).click();
  await expect(page.getByText('About the same as similar roles')).toBeVisible();

  // The policy does refuse what it should: another Supabase project, for one.
  await page.evaluate(() => fetch('https://other-project.supabase.co/').catch(() => undefined));
  await expect.poll(() => refused.length).toBeGreaterThan(0);
  expect(refused.filter((what) => !what.includes('other-project.supabase.co'))).toEqual([]);
});
