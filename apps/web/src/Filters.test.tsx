import { PAY_FLOORS, type RoleFilters } from '@radar/shared';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Api, OptionCounts } from './api.js';
import { readSearchParams, toFilters } from './searchParams.js';
import { open, page, role } from './testing.js';

beforeEach(() => window.localStorage.clear());
afterEach(cleanup);

const EVERY_FILTER =
  '/?where=philly,NY&workplace=hybrid&level=senior,director&type=tpm&company=northlake-bank' +
  '&pay=175000&nopay=hide&posted=7&ghosts=hide';

const COMPANIES = [
  { slug: 'harborline', name: 'Harborline Health' },
  { slug: 'northlake-bank', name: 'Northlake Bank' },
];

const searches = () => vi.fn<Api['searchRoles']>(async () => page([role(1)]));
const lastFilters = (search: ReturnType<typeof searches>) =>
  search.mock.lastCall?.[0] as RoleFilters;
const box = (name: string) => screen.findByRole<HTMLInputElement>('checkbox', { name });
const slider = () => screen.getByRole<HTMLInputElement>('slider', { name: 'Lowest pay' });
/** A workplace in the band above the list. */
const segment = (name: string) =>
  screen.getByRole('button', { name: new RegExp(`^[\\d,]* ?${name}$`) });
const chipNames = () =>
  screen.queryAllByRole('button', { name: /^Remove / }).map((chip) => chip.textContent);

describe('the address', () => {
  it('sets every filter when it is opened or reloaded', async () => {
    const search = searches();
    const history = open(EVERY_FILTER, search, {
      api: { listCompanies: async () => COMPANIES },
    });
    await screen.findByRole('button', { name: 'Remove Northlake Bank' });
    expect(lastFilters(search)).toEqual({
      region: ['philly', 'NY'],
      workplace: ['hybrid'],
      level: ['senior', 'director'],
      family: ['tpm'],
      company: ['northlake-bank'],
      pay_min: 175000,
      include_unknown_pay: false,
      posted_within_days: 7,
      hide_ghost: true,
    });
    expect(chipNames()).toEqual([
      'Remove Greater Philadelphia',
      'Remove New York State',
      'Remove Hybrid',
      'Remove $175k or more',
      'Remove Only roles that post pay',
      'Remove Posted in the past week',
      'Remove Ghost jobs hidden',
      'Remove Senior',
      'Remove Director',
      'Remove Technical product manager',
      'Remove Northlake Bank',
    ]);
    expect((await box('New York State')).checked).toBe(true);
    expect(slider().value).toBe('175000');
    expect(segment('Hybrid').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByLabelText<HTMLSelectElement>('Posted').value).toBe('7');
    expect(history.location.href).toBe(EVERY_FILTER);
  });

  it('drops what the search would refuse', async () => {
    const search = searches();
    open(
      '/?where=atlantis,NY&workplace=office&level=boss&type=x&company=A%20B&pay=1e9&nopay=hide' +
        '&posted=soon&ghosts=yes&industry=banks',
      search,
    );
    await screen.findByRole('heading', { name: '1 role' });
    expect(search.mock.calls.map(([filters]) => filters)).toEqual([{ region: ['NY'] }]);
    expect(chipNames()).toEqual(['Remove New York State']);
  });

  it('reads the same settings again from what it has read', () => {
    const params = readSearchParams({
      level: 'director,senior,senior',
      pay: '150000',
      posted: '1',
    });
    expect(params).toMatchObject({ level: ['senior', 'director'], pay: 150000, posted: 1 });
    expect(readSearchParams({ ...params })).toEqual(params);
    // Without a pay floor there is nothing to leave out.
    expect(toFilters(readSearchParams({ nopay: 'hide' }), null)).toEqual({});
  });

  it('follows each change, and Back and Forward undo and redo it', async () => {
    const search = searches();
    const history = open('/', search);
    fireEvent.click(await box('Senior'));
    await waitFor(() => expect(history.location.href).toBe('/?level=senior'));
    fireEvent.click(await box('Director'));
    await waitFor(() => expect(history.location.href).toBe('/?level=senior,director'));
    expect(lastFilters(search)).toEqual({ level: ['senior', 'director'] });

    act(() => history.back());
    await waitFor(() => expect(chipNames()).toEqual(['Remove Senior']));
    expect((await box('Director')).checked).toBe(false);
    act(() => history.forward());
    await waitFor(() => expect(chipNames()).toEqual(['Remove Senior', 'Remove Director']));
    fireEvent.click(await box('Senior'));
    fireEvent.click(await box('Director'));
    await waitFor(() => expect(history.location.href).toBe('/'));
  });
});

describe('chips', () => {
  it('take out one filter, or all of them but not the search', async () => {
    const history = open('/?q=ai&level=senior&workplace=remote,hybrid&sort=pay');
    fireEvent.click(await screen.findByRole('button', { name: 'Remove Remote' }));
    await waitFor(() =>
      expect(history.location.href).toBe('/?q=ai&sort=pay&workplace=hybrid&level=senior'),
    );
    expect(document.activeElement?.tagName).toBe('H1');
    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }));
    await waitFor(() => expect(history.location.href).toBe('/?q=ai&sort=pay'));
    expect(chipNames()).toEqual([]);
    expect(screen.queryByRole('button', { name: 'Clear all' })).toBeNull();
  });
});

const COUNTS: OptionCounts = {
  level: { senior: 1240, director: 1 },
  family: { tpm: 9 },
  workplace: { remote: 30, hybrid: 20, onsite: 5, unknown: 12 },
  region: { philly: 41 },
};
const counting = () => vi.fn<Api['countOptions']>(async () => COUNTS);

describe('workplaces', () => {
  it('have a button each with its number of roles', async () => {
    const countOptions = counting();
    const history = open('/?level=senior&sort=pay', searches(), { api: { countOptions } });
    await screen.findByRole('button', { name: '30 Remote' });
    expect(segment('Not stated').textContent).toBe('12 Not stated');

    fireEvent.click(segment('Hybrid'));
    await waitFor(() =>
      expect(history.location.href).toBe('/?sort=pay&workplace=hybrid&level=senior'),
    );
    await screen.findByText("12 more roles match but don't state a workplace.");
    expect(segment('Hybrid').getAttribute('aria-pressed')).toBe('true');
    expect(segment('Remote').getAttribute('aria-pressed')).toBe('false');
    // One question for each search. The order doesn't change the numbers.
    expect(countOptions.mock.calls.map(([filters]) => filters)).toEqual([
      { level: ['senior'] },
      { level: ['senior'], workplace: ['hybrid'] },
    ]);
  });

  it('says how many roles a choice leaves out, and includes them on request', async () => {
    const history = open('/?workplace=hybrid&level=senior', searches(), {
      api: { countOptions: counting() },
    });
    await screen.findByText("12 more roles match but don't state a workplace.");
    fireEvent.click(screen.getByRole('button', { name: 'Include them' }));
    await waitFor(() =>
      expect(history.location.href).toBe('/?workplace=hybrid,unknown&level=senior'),
    );
    expect(screen.queryByText(/match but don't state a workplace/)).toBeNull();
    expect(chipNames()).toContain('Remove Workplace not stated');
  });

  it('says nothing when no role is left out', async () => {
    open('/?workplace=hybrid', searches());
    await screen.findByRole('button', { name: '0 Hybrid' });
    expect(screen.queryByText(/state a workplace\./)).toBeNull();
  });

  it('still filters, and says that roles are left out, when they cannot be counted', async () => {
    const countOptions = vi.fn<Api['countOptions']>().mockRejectedValue(new Error('offline'));
    const history = open('/?workplace=hybrid', searches(), { api: { countOptions } });
    await screen.findByText("Roles that don't state a workplace are left out.");
    expect(document.getElementById(described(await box('Senior')))).toBeNull();
    fireEvent.click(segment('Remote'));
    await waitFor(() => expect(history.location.href).toBe('/?workplace=remote,hybrid'));
  });
});

/** The id of what describes a checkbox. */
const described = (input: HTMLElement) => input.getAttribute('aria-describedby') ?? '';

describe('option counts', () => {
  const count = async (name: string) =>
    document.getElementById(described(await box(name)))?.textContent;

  it('stand beside levels, places and role types, and describe them', async () => {
    open('/?type=tpm', searches(), { api: { countOptions: counting() } });
    await screen.findByRole('button', { name: '30 Remote' });
    expect(await count('Senior')).toBe('1,240 roles');
    expect(await count('Director')).toBe('1 role');
    expect(await count('VP')).toBe('0 roles');
    expect(await count('Greater Philadelphia')).toBe('41 roles');
    expect(await count('New York State')).toBe('0 roles');
    expect(await count('Technical product manager')).toBe('9 roles');
  });

  it("are on the phone's filter screen, workplaces too", async () => {
    open('/', searches(), { phone: true, api: { countOptions: counting() } });
    await screen.findByRole('button', { name: '30 Remote' });
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }));
    expect(await count('Remote')).toBe('30 roles');
    expect(await count('Senior')).toBe('1,240 roles');
  });
});

describe('pay', () => {
  it('keeps roles without pay unless that is turned off', async () => {
    const search = searches();
    const history = open('/?pay=200000', search);
    const include = await box("Include roles that don't post pay");
    expect(lastFilters(search)).toEqual({ pay_min: 200000, include_unknown_pay: true });
    fireEvent.click(include);
    await waitFor(() => expect(history.location.href).toBe('/?pay=200000&nopay=hide'));
    fireEvent.click(screen.getByRole('button', { name: 'Remove $200k or more' }));
    await waitFor(() => expect(history.location.href).toBe('/'));
    expect(slider().value).toBe('75000');
  });

  it('searches once the slider rests, as one step in the history', async () => {
    const search = searches();
    const history = open('/', search);
    await screen.findByRole('heading', { name: '1 role' });
    expect(slider().getAttribute('aria-valuetext')).toBe('Any pay');
    for (const value of ['100000', '125000', '275000']) {
      fireEvent.change(slider(), { target: { value } });
    }
    // The label follows at once.
    expect(slider().getAttribute('aria-valuetext')).toBe('$275k or more');
    await waitFor(() => expect(history.location.href).toBe('/?pay=275000'));
    expect(search).toHaveBeenCalledTimes(2);
    act(() => history.back());
    await waitFor(() => expect(slider().value).toBe('75000'));
    await new Promise((done) => setTimeout(done, 350));
    expect(history.location.href).toBe('/');
  });

  it('has a stop on the slider for every floor the address accepts', async () => {
    open('/');
    await screen.findByRole('slider');
    const { min, max, step } = slider();
    const stops = [];
    for (let at = Number(min) + Number(step); at <= Number(max); at += Number(step)) stops.push(at);
    expect(stops).toEqual(PAY_FLOORS);
  });
});

describe('finding a place or company', () => {
  it('finds places by part of the name or the code', async () => {
    open('/');
    const find = await screen.findByLabelText('Find a state, province or area');
    const where = within(screen.getByRole('group', { name: 'Where' }));
    const names = () => where.queryAllByRole('checkbox').map((c) => c.parentElement?.textContent);
    expect(names()).toHaveLength(5);
    for (const [text, first] of [
      ['ny', 'New York State'],
      ['jers', 'New Jersey'],
      ['Montréal', 'Montreal area'],
      ['washington d', 'Washington, DC'],
    ]) {
      fireEvent.change(find, { target: { value: text } });
      expect(names()).toEqual([first]);
    }
    fireEvent.change(find, { target: { value: 'boston' } });
    expect(names()).toEqual([]);
    where.getByText(/Try the state or province/);
  });

  it('keeps an unticked place in view', async () => {
    const history = open('/?where=OH');
    fireEvent.click(await box('Ohio'));
    await waitFor(() => expect(history.location.href).toBe('/'));
    expect((await box('Ohio')).checked).toBe(false);
  });

  it('loads the companies when they are needed', async () => {
    const listCompanies = vi.fn<Api['listCompanies']>(async () => COMPANIES);
    const history = open('/', searches(), { api: { listCompanies } });
    await screen.findByRole('heading', { name: '1 role' });
    expect(listCompanies).not.toHaveBeenCalled();
    const more = screen.getByText('More filters').closest('details') as HTMLDetailsElement;
    more.open = true;
    fireEvent(more, new Event('toggle'));
    fireEvent.change(await screen.findByLabelText('Find a company'), { target: { value: 'har' } });
    fireEvent.click(await box('Harborline Health'));
    await waitFor(() => expect(history.location.href).toBe('/?company=harborline'));
  });
});

describe('no matches', () => {
  it('offers to clear the filters', async () => {
    const history = open('/?q=ai&level=vp', async () => page([]));
    await screen.findByRole('heading', { name: 'No open roles match “ai” and your filters' });
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    await waitFor(() => expect(history.location.href).toBe('/?q=ai'));
  });
});

describe('on a phone', () => {
  const openScreen = async () =>
    fireEvent.click(await screen.findByRole('button', { name: 'Filters' }));
  const isClosed = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

  it('has the sort and filters on their own screen, with the number of roles', async () => {
    const search = vi.fn<Api['searchRoles']>(async ({ level }) =>
      page([role(1)], { total: level ? 24 : 2344 }),
    );
    const history = open('/', search, { phone: true });
    await screen.findByRole('heading', { name: '2,344 roles' });
    expect(screen.queryByLabelText('Sort')).toBeNull();
    await openScreen();
    await screen.findByRole('button', { name: 'Show 2,344 roles' });
    fireEvent.change(screen.getByLabelText('Sort'), { target: { value: 'pay' } });
    fireEvent.click(await box('Senior'));
    fireEvent.click(await screen.findByRole('button', { name: 'Show 24 roles' }));
    await isClosed();
    expect(history.location.href).toBe('/?sort=pay&level=senior');
    // One step back, however much was changed.
    act(() => history.back());
    await waitFor(() => expect(history.location.href).toBe('/'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('closes with Back, and leaves no step behind when nothing changed', async () => {
    const history = open('/?level=vp', searches(), { phone: true });
    await openScreen();
    await screen.findByRole('dialog', { name: 'Filters' });
    act(() => history.back());
    await isClosed();
    expect(history.location.href).toBe('/?level=vp');

    await openScreen();
    fireEvent.click(await screen.findByRole('button', { name: 'Close filters' }));
    await isClosed();
    expect(history.canGoBack()).toBe(false);
  });

  it('closes with Escape and keeps what was changed', async () => {
    const history = open('/', searches(), { phone: true });
    await openScreen();
    fireEvent.click(await box('Senior'));
    await waitFor(() => expect(history.location.href).toBe('/?level=senior'));
    act(() => screen.getByRole<HTMLDialogElement>('dialog').close());
    await isClosed();
    expect(history.location.href).toBe('/?level=senior');
  });
});
