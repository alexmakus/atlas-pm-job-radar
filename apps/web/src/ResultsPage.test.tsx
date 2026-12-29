import type { RoleFilters } from '@radar/shared';
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Api } from './api.js';
import { open, page, role } from './testing.js';
import { recordActivity } from './visit.js';

const HOUR = 60 * 60 * 1000;

beforeEach(() => window.localStorage.clear());
afterEach(cleanup);

const count = (name: string) => screen.findByRole('heading', { level: 1, name });
const filtersOf = (search: { mock: { calls: unknown[][] } }) =>
  search.mock.calls.map(([filters]) => filters as RoleFilters);

/** As if the last visit ended this many hours ago. */
function visitedBefore(hours: number) {
  recordActivity(Date.now() - hours * HOUR);
}

describe('results', () => {
  it('shows each role with a link to its posting', async () => {
    open('/', async () => page([role(7, { is_ghost_suspect: true, days_open: 112 })]));
    await count('1 role');
    const link = screen.getByRole('link', { name: /Product Manager 7/ });
    expect(link.getAttribute('href')).toBe('https://jobs.example/7');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    for (const text of ['Northlake Bank', 'Wilmington, DE (hybrid)', '$165k to 205k', 'Today']) {
      expect(screen.getByText(text)).toBeTruthy();
    }
    expect(screen.getByText('Open 112 days')).toBeTruthy();
  });

  it('shows a role whose address is not a web link without linking it', async () => {
    open('/', async () => page([role(7, { url: null })]));
    await count('1 role');
    expect(screen.queryByRole('link', { name: /Product Manager 7/ })).toBeNull();
  });

  it('adds the next page below and moves focus to its first role', async () => {
    const search = vi.fn<Api['searchRoles']>(async (_filters, cursor) =>
      cursor === 'next'
        ? page([role(3)], { total: null })
        : page([role(1), role(2)], { total: 3, next_cursor: 'next' }),
    );
    open('/', search);
    await count('3 roles');
    expect(screen.getByText('Showing 2 of 3')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show more roles' }));
    const third = await screen.findByRole('link', { name: /Product Manager 3/ });
    expect(screen.getByRole('link', { name: /Product Manager 1/ })).toBeTruthy();
    expect(document.activeElement).toBe(third);
    expect(screen.queryByRole('button', { name: 'Show more roles' })).toBeNull();
  });

  it('keeps the list when the next page fails', async () => {
    open('/', async (_filters, cursor) => {
      if (cursor) throw new Error('offline');
      return page([role(1)], { total: 2, next_cursor: 'next' });
    });
    await count('2 roles');
    fireEvent.click(screen.getByRole('button', { name: 'Show more roles' }));
    await screen.findByText(/couldn't load more/);
    expect(screen.getByRole('link', { name: /Product Manager 1/ })).toBeTruthy();
  });

  it('offers another try when the search fails', async () => {
    const search = vi.fn<Api['searchRoles']>(async () => page([role(1)]));
    search.mockRejectedValueOnce(new Error('offline'));
    open('/?q=payments', search);
    await screen.findByRole('heading', { name: "We couldn't load roles" });
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await count('1 role');
    expect(filtersOf(search)).toEqual([{ q: 'payments' }, { q: 'payments' }]);
  });
});

describe('search and sort', () => {
  it('searches after a pause, and Back returns to the list before', async () => {
    const search = vi.fn<Api['searchRoles']>(async ({ q }) => page(q ? [role(1)] : []));
    const history = open('/', search);
    const box = await screen.findByRole('searchbox');
    fireEvent.focus(box);
    for (const value of ['pay', 'payments ']) fireEvent.change(box, { target: { value } });
    await count('1 role');
    expect(history.location.href).toBe('/?q=payments');
    expect(filtersOf(search)).toEqual([{}, { q: 'payments' }]);

    // More typing in the same search doesn't add to the history.
    fireEvent.change(box, { target: { value: 'payments api' } });
    await waitFor(() => expect(history.location.href).toBe('/?q=payments+api'));
    act(() => history.back());
    await waitFor(() => expect(history.location.href).toBe('/'));
    expect((box as HTMLInputElement).value).toBe('');
    // The emptied box must not start a search of its own.
    await new Promise((done) => setTimeout(done, 350));
    expect(history.location.href).toBe('/');
  });

  it('puts the sort in the address and keeps it out when it is the usual one', async () => {
    const history = open('/?q=ai');
    const sort = (await screen.findByLabelText('Sort')) as HTMLSelectElement;
    expect(sort.value).toBe('relevance');
    fireEvent.change(sort, { target: { value: 'pay' } });
    await waitFor(() => expect(history.location.href).toBe('/?q=ai&sort=pay'));
    fireEvent.change(sort, { target: { value: 'relevance' } });
    await waitFor(() => expect(history.location.href).toBe('/?q=ai'));
  });

  it('never passes on what the address should not hold', async () => {
    const search = vi.fn<Api['searchRoles']>(async () => page([]));
    open('/?sort=relevance&colour=red&new=yes', search);
    await screen.findByText('No open roles yet');
    expect(filtersOf(search)).toEqual([{}]);
  });

  it('clears a search that finds nothing', async () => {
    const history = open('/?q=zebra');
    await screen.findByRole('heading', { name: 'No open roles match “zebra”' });
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    await waitFor(() => expect(history.location.href).toBe('/'));
    expect((screen.getByRole('searchbox') as HTMLInputElement).value).toBe('');
  });
});

describe('new since the last visit', () => {
  it('has no switch or label on a first visit, even if the link asks for new roles', async () => {
    const search = vi.fn<Api['searchRoles']>(async () => page([role(1)]));
    open('/?new=1', search);
    await count('1 role');
    expect(screen.queryByRole('group', { name: 'Show' })).toBeNull();
    expect(screen.queryByText('New', { ignore: 'button' })).toBeNull();
    expect(filtersOf(search)).toEqual([{}]);
  });

  it('labels new roles and can show only those', async () => {
    visitedBefore(24);
    const old = new Date(Date.now() - 48 * HOUR).toISOString();
    const search = vi.fn<Api['searchRoles']>(async (filters) =>
      page(filters.first_seen_since ? [] : [role(1), role(2, { first_seen_at: old })]),
    );
    open('/', search);
    await count('2 roles');
    expect(screen.getAllByText('New', { ignore: 'button' })).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'New since yesterday' }));
    await screen.findByRole('heading', { name: 'Nothing new since yesterday' });
    const sent = Date.parse(filtersOf(search)[1]?.first_seen_since ?? '');
    expect(Math.abs(sent - (Date.now() - 24 * HOUR))).toBeLessThan(5000);

    fireEvent.click(screen.getByRole('button', { name: 'Show all roles' }));
    await count('2 roles');
  });
});

describe('late crawl', () => {
  const LATE = /Our nightly check is late/;
  const show = async (lastCrawl: Api['lastCrawl']) => {
    const asked = vi.fn(lastCrawl);
    open('/', async () => page([role(1)]), { api: { lastCrawl: asked } });
    await count('1 role');
    await waitFor(() => expect(asked).toHaveBeenCalled());
    await act(async () => {});
  };

  it('says when the roles were last updated', async () => {
    await show(async () => Date.now() - 37 * HOUR);
    expect((await screen.findByText(LATE)).textContent).toMatch(/^Roles were last updated \w+\. /);
  });

  it.each<[string, Api['lastCrawl']]>([
    ['the last crawl is recent enough', async () => Date.now() - 35 * HOUR],
    ['there has been no crawl', async () => null],
    ['the time cannot be read', () => Promise.reject(new Error('no such function'))],
  ])('says nothing when %s', async (_when, lastCrawl) => {
    await show(lastCrawl);
    expect(screen.queryByText(LATE)).toBeNull();
    expect(screen.getByRole('link', { name: /Product Manager 1/ })).toBeTruthy();
  });
});
