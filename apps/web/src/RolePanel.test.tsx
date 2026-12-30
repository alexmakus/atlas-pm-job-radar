import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Api, RoleDetail } from './api.js';
import { readRoleId } from './RolePanel.js';
import { open, openRole, page, role } from './testing.js';

const DAY = 24 * 60 * 60 * 1000;
const daysBack = (days: number) => new Date(Date.now() - days * DAY).toISOString();

beforeEach(() => window.localStorage.clear());
afterEach(cleanup);

const list = async () => page([role(1), role(2)]);
const title = (name: string) => screen.findByRole('heading', { level: 2, name });
const row = (id: number) => screen.findByRole('link', { name: `Product Manager ${id}` });
/** Opens a role's address and waits for its title. */
async function show(detail: RoleDetail, phone = false) {
  const history = open('/roles/7', list, { phone, api: { getRole: async () => detail } });
  await title(detail.status === 'open' ? detail.title : 'This role has closed');
  return history;
}
const fact = (name: string) => screen.getByText(name, { selector: 'dt' }).nextSibling?.textContent;

it('reads only whole numbers as a role', () => {
  expect(['12', '0', '-1', '1.5', '1e3', 'abc', '9'.repeat(20)].map(readRoleId)).toEqual([
    12,
    ...Array(6).fill(null),
  ]);
});

describe.each([
  ['computer', false],
  ['phone', true],
])('on a %s', (_name, phone) => {
  it('opens a role from the list, keeps the search, and Back returns to it', async () => {
    const search = vi.fn<Api['searchRoles']>(list);
    const history = open('/?q=ai&level=senior', search, { phone });
    fireEvent.click(await row(2));
    await screen.findByText('From the posting');
    // The row in the list is a heading too.
    const heading = screen
      .getAllByRole('heading', { name: 'Product Manager 2' })
      .find((h) => !h.querySelector('a'));
    expect(history.location.href).toBe('/roles/2?q=ai&level=senior');
    await waitFor(() => expect(document.activeElement).toBe(heading));
    expect(document.title).toBe('Product Manager 2 at Northlake Bank | Atlas PM Job Radar');
    expect(search).toHaveBeenCalledTimes(1);

    act(() => history.back());
    await waitFor(() => expect(history.location.href).toBe('/?q=ai&level=senior'));
    await waitFor(() => expect(screen.queryByText('From the posting')).toBeNull());
    expect(await row(2)).toBeTruthy();
    expect(search).toHaveBeenCalledTimes(1);
  });

  it('opens directly from a link, with a link to the posting in a new tab', async () => {
    await show(openRole(7), phone);
    const link = screen.getByRole('link', { name: /View posting on employer's site/ });
    expect(link.getAttribute('href')).toBe('https://jobs.example/7');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
  });
});

it('closes on a computer, back on the row it came from', async () => {
  const history = open('/?level=senior', list);
  fireEvent.click(await row(2));
  await screen.findByText('From the posting');
  expect((await row(2)).getAttribute('aria-current')).toBe('page');
  fireEvent.click(screen.getByRole('button', { name: 'Close role' }));
  await screen.findByText('Choose a role to see its details here.');
  expect(history.location.href).toBe('/?level=senior');
  expect(document.activeElement).toBe(await row(2));
});

it('stays open while the filters beside it change', async () => {
  const history = await show(openRole(7));
  fireEvent.click(screen.getByRole('button', { name: /Hybrid$/ }));
  await waitFor(() => expect(history.location.href).toBe('/roles/7?workplace=hybrid'));
  expect(screen.getByText('From the posting')).toBeTruthy();
});

it('ignores a late close event on a phone, and closes on Escape', async () => {
  const history = await show(openRole(7), true);
  const dialog = screen.getByRole<HTMLDialogElement>('dialog');
  fireEvent(dialog, new Event('close'));
  expect(history.location.href).toBe('/roles/7');
  act(() => dialog.close());
  await waitFor(() => expect(history.location.href).toBe('/'));
});

it('goes from a direct link to the list on a phone', async () => {
  const history = await show(openRole(7), true);
  fireEvent.click(screen.getByRole('button', { name: 'Results' }));
  await waitFor(() => expect(history.location.href).toBe('/'));
  expect(screen.queryByRole('dialog')).toBeNull();
});

describe('details', () => {
  it('shows every field', async () => {
    await show(
      openRole(7, {
        industry: 'Fintech',
        workplace_type: 'remote',
        remote_scope: 'us_ca',
        pay_source: 'description',
        employer_posted_at: daysBack(3),
      }),
    );
    const pay = within(screen.getByRole('region', { name: 'Pay' }));
    expect(pay.getByText('$165k–205k')).toBeTruthy();
    expect(pay.getByText('Taken from the text of the posting.')).toBeTruthy();
    expect(fact('Location')).toBe('Wilmington, DE (New Castle County)');
    expect(fact('Workplace')).toBe('Remote (US and Canada)');
    expect(fact('Level')).toBe('Senior');
    expect(fact('Role type')).toBe('Product manager');
    expect(fact('Employment')).toBe('Full time');
    expect(fact('Industry')).toBe('Fintech');
    expect(fact('Posted')).toMatch(/^3 days ago \(/);
    expect(fact('First seen')).toBe('Today');
    expect(fact('Last seen')).toBe('Today');
    const age = within(screen.getByRole('region', { name: 'Days open' }));
    expect(age.getByText('First day open')).toBeTruthy();
    expect(age.getByText('Flagged at 90 days')).toBeTruthy();
  });

  it('says so when the employer gives no date, workplace or usable link', async () => {
    await show(
      openRole(7, {
        employer_posted_at: null,
        posted_at_precision: 'none',
        workplace_type: 'unknown',
        url: null,
      }),
    );
    expect(fact('Posted')).toBe('Date not published by employer');
    expect(fact('Workplace')).toBe('Not stated by the employer');
    expect(screen.queryByRole('link', { name: /View posting/ })).toBeNull();
    expect(screen.getByText(/don't have a working link/)).toBeTruthy();
  });

  it.each([
    [{ days_open: 112, is_ghost_suspect: true }, 90, /^Possible ghost job: open 112 days/],
    [
      { days_open: 60, is_ghost_suspect: true, is_repost: true },
      45,
      /^Possible ghost job: reposted, and open 60 days/,
    ],
    [{ days_open: 20, is_repost: true }, 45, /^Reposted\. Days count from the original/],
  ])('explains the flag %#', async (changes, flagAt, reason) => {
    await show(openRole(7, changes));
    expect(screen.getByText(`Flagged at ${flagAt} days`)).toBeTruthy();
    expect(screen.getByText(reason)).toBeTruthy();
  });

  it('shows HTML in a posting as text', async () => {
    const html = '<img src=x onerror="alert(1)"> <b>Own</b> payments.';
    await show(openRole(7, { description_excerpt: html, title: '<i>PM</i>' }));
    expect(screen.getByText(html)).toBeTruthy();
    expect(document.querySelector('img, b, i')).toBeNull();
  });
});

describe('copy link', () => {
  const clipboard = (writeText: () => Promise<void>) =>
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });

  it('copies the address', async () => {
    const write = vi.fn(async () => {});
    clipboard(write);
    await show(openRole(7));
    fireEvent.click(screen.getByRole('button', { name: 'Copy link' }));
    await screen.findByRole('button', { name: 'Copied' });
    expect(write).toHaveBeenCalledWith(window.location.href);
  });

  it('says when it could not', async () => {
    clipboard(() => Promise.reject(new Error('blocked')));
    await show(openRole(7));
    fireEvent.click(screen.getByRole('button', { name: 'Copy link' }));
    await screen.findByRole('button', { name: /Couldn't copy/ });
  });
});

describe('no open role', () => {
  it('says when a role closed, and offers the company', async () => {
    await show({
      status: 'closed',
      id: 7,
      title: 'Director of Product',
      company: 'Northlake Bank',
      company_slug: 'northlake-bank',
      listed_at: '2025-11-03T15:00:00Z',
      closed_at: '2025-12-20T15:00:00Z',
    });
    const panel = within(screen.getByRole('region', { name: 'Role details' }));
    expect(panel.getByText(/was listed Nov 3, 2025 and closed Dec 20, 2025/)).toBeTruthy();
    const link = panel.getByRole('link', { name: 'See all open roles at Northlake Bank' });
    expect(link.getAttribute('href')).toBe('/?company=northlake-bank');
    expect(panel.queryByRole('link', { name: /View posting/ })).toBeNull();
  });

  it('says when there is no such role, without asking about a bad number', async () => {
    const getRole = vi.fn(async () => null);
    open('/roles/99', list, { api: { getRole } });
    await title("We can't find this role");
    expect(getRole).toHaveBeenCalledTimes(1);
    cleanup();
    open('/roles/abc', list, { api: { getRole } });
    await title("We can't find this role");
    expect(getRole).toHaveBeenCalledTimes(1);
  });

  it('offers another try when loading fails', async () => {
    const getRole = vi.fn<Api['getRole']>(async (id) => openRole(id));
    getRole.mockRejectedValueOnce(new Error('offline'));
    open('/roles/7', list, { api: { getRole } });
    await title("We couldn't load this role");
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await title('Product Manager 7');
  });
});

it('compares pay with similar roles, only when there is enough to compare with', async () => {
  const comparison = { others: 41, median: 167000 };
  await show(openRole(7, { pay_comparison: comparison }));
  const pay = screen.getByRole('region', { name: 'Pay' });
  expect(pay.textContent).toContain('$18k above similar roles');
  expect(pay.textContent).toContain(
    '41 other Senior roles post pay. Their median is $167k (dashed line). We compare it with the middle of this range.',
  );
  cleanup();
  await show(openRole(7));
  expect(screen.getByRole('region', { name: 'Pay' }).textContent).not.toContain('similar roles');
});
