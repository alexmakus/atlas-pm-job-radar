import { cleanup, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { Api, CrawlRun, CrawlStatus } from './api.js';
import { open } from './testing.js';

afterEach(cleanup);

const HOUR = 60 * 60 * 1000;
const hoursAgo = (hours: number) => new Date(Date.now() - hours * HOUR).toISOString();

const run = (id: number, changes: Partial<CrawlRun> = {}): CrawlRun => ({
  id,
  started_at: hoursAgo(3),
  finished_at: hoursAgo(2),
  status: 'succeeded',
  boards_total: 759,
  boards_read: 735,
  boards_partly_read: 12,
  boards_failed: 20,
  boards_skipped: 4,
  roles_opened: 41,
  roles_closed: 17,
  ...changes,
});

const status = (changes: Partial<CrawlStatus> = {}): CrawlStatus => ({
  last_crawl_at: Date.now() - 2 * HOUR,
  runs: [run(1)],
  platforms: [{ platform: 'icims', boards_read: 30, boards_failed: 2, boards_skipped: 1 }],
  attention: [],
  attention_total: 0,
  ...changes,
});

const openAdmin = (crawlStatus: Api['crawlStatus']) =>
  open('/admin', undefined, { api: { crawlStatus } });

describe('crawl status', () => {
  it('shows the last run, by job system too', async () => {
    openAdmin(async () => status());
    expect(await screen.findByText('735 of 759')).toBeTruthy();
    expect(screen.getByText(/, after 1 h\.$/)).toBeTruthy();
    expect(screen.getByText(/^12 of the boards were read only in part/)).toBeTruthy();
    const systems = screen.getByRole('table', { name: 'Last run by job system' });
    expect(within(systems).getByRole('row', { name: 'iCIMS 30 2 1' })).toBeTruthy();
    expect(screen.getByText('None. Every board could be read recently.')).toBeTruthy();
    expect(screen.queryByText(/is late/)).toBeNull();
  });

  it('calls the check late after 36 hours, like the results list', async () => {
    openAdmin(async () => status({ last_crawl_at: Date.now() - 37 * HOUR }));
    expect(await screen.findByText(/The nightly check is late/)).toBeTruthy();
    cleanup();
    openAdmin(async () => status({ last_crawl_at: Date.now() - 35 * HOUR }));
    await screen.findByText('735 of 759');
    expect(screen.queryByText(/is late/)).toBeNull();
  });

  it('lists the boards that need attention, with errors as plain text', async () => {
    const board = { platform: 'lever', last_read_at: null, error: null };
    openAdmin(async () =>
      status({
        attention: [
          {
            ...board,
            board_id: 1,
            company: 'Northlake Bank',
            token: 'northlake',
            failures_in_a_row: 5,
            error: '<img src=x> HTTP 404',
          },
          { ...board, board_id: 2, company: 'Zed', token: 'zed', failures_in_a_row: 0 },
        ],
        attention_total: 120,
      }),
    );
    expect(await screen.findByText('Failed 5 times in a row. Never read.')).toBeTruthy();
    expect(screen.getByText('Lever, northlake: <img src=x> HTTP 404')).toBeTruthy();
    expect(document.querySelector('main img')).toBeNull();
    expect(screen.getByText('Not reached in the last three runs. Never read.')).toBeTruthy();
    expect(screen.getByText('Showing the first 2 of 120.')).toBeTruthy();
  });

  it('tells a running check from one that stopped, and marks bad nights', async () => {
    const unfinished = { finished_at: null, status: 'running', boards_read: 0 };
    openAdmin(async () =>
      status({
        runs: [
          run(4, { ...unfinished, started_at: hoursAgo(1) }),
          run(3, { status: 'failed' }),
          run(2, { ...unfinished, started_at: hoursAgo(30) }),
        ],
      }),
    );
    expect(await screen.findByText(/^A check is running now/)).toBeTruthy();
    expect(screen.getByText(/^This run had a problem/)).toBeTruthy();
    const nights = within(screen.getByRole('table', { name: 'Recent nights' }));
    const [, first, second, third] = nights.getAllByRole('row');
    expect(first?.textContent).toMatch(/Running––––$/);
    expect(second?.textContent).toMatch(/Had a problem735204117$/);
    expect(third?.textContent).toMatch(/Didn't finish––––$/);
  });

  it('works before the first check', async () => {
    openAdmin(async () => status({ last_crawl_at: null, runs: [], platforms: [] }));
    expect(await screen.findByText("There hasn't been a nightly check yet.")).toBeTruthy();
  });

  it('looks like any unknown address to a member', async () => {
    openAdmin(async () => null);
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeTruthy();
    expect(screen.queryByText(/crawl/i)).toBeNull();
  });

  it('offers to try again when it fails', async () => {
    openAdmin(() => Promise.reject(new Error('no')));
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeTruthy();
  });
});

describe('the link on the account page', () => {
  it('is there for an admin', async () => {
    open('/account', undefined, { api: { isAdmin: async () => true } });
    const link = await screen.findByRole('link', { name: 'Crawl status' });
    expect(link.getAttribute('href')).toBe('/admin');
  });

  it.each([
    ['a member', async () => false],
    ['someone we could not check', () => Promise.reject(new Error('no'))],
  ])('is not there for %s', async (_who, isAdmin) => {
    open('/account', undefined, { api: { isAdmin } });
    await screen.findByRole('heading', { name: 'Account' });
    await new Promise((done) => setTimeout(done, 20));
    expect(screen.queryByRole('link', { name: 'Crawl status' })).toBeNull();
  });
});
