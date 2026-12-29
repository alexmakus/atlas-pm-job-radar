import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { keepsList, parseSearch, stringifySearch } from './router.js';
import { open } from './testing.js';

afterEach(cleanup);

describe('addresses', () => {
  it('stay readable and unchanged after a round trip', () => {
    for (const search of ['?where=philly&level=senior,director&pay=175000', '?q=a%26b+c', '']) {
      expect(stringifySearch(parseSearch(search))).toBe(search);
    }
  });

  it('are not rewritten when the app opens', async () => {
    const history = open('/account?level=senior,director&pay=175000');
    await screen.findByRole('heading', { name: 'Account' });
    expect(history.location.href).toBe('/account?level=senior,director&pay=175000');
  });
});

it('leaves the list where it is when a role or the filter screen opens or closes', () => {
  const at = (href: string, state = {}) => {
    const url = new URL(href, 'https://radar.example');
    return { href, pathname: url.pathname, search: parseSearch(url.search), state } as never;
  };
  // The same search, with its parts in another order.
  expect(keepsList(at('/roles/7?level=vp&where=NY'), at('/?where=NY&level=vp'))).toBe(true);
  expect(keepsList(at('/roles/7'), at('/roles/8'))).toBe(true);
  expect(keepsList(at('/?q=ai', { filtersFrom: '/?q=ai' }), at('/?q=ai'))).toBe(true);

  expect(keepsList(at('/roles/7?q=ai'), at('/'))).toBe(false);
  expect(keepsList(at('/?q=ai'), at('/?q=pay'))).toBe(false);
  expect(keepsList(at('/?level=vp', { filtersFrom: '/' }), at('/?level=vp'))).toBe(false);
  expect(keepsList(at('/account'), at('/'))).toBe(false);
});

describe('pages', () => {
  it('marks the current page in the header', async () => {
    open('/');
    fireEvent.click(await screen.findByRole('link', { name: 'Account' }));
    await screen.findByRole('heading', { name: 'Account' });
    expect(screen.getByRole('link', { name: 'Account' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('link', { name: 'Search' }).getAttribute('aria-current')).toBeNull();
    expect(document.title).toBe('Account | Atlas PM Job Radar');
    expect(screen.queryByRole('searchbox')).toBeNull();
  });

  it('offers a way back from an unknown address', async () => {
    open('/nothing-here');
    await screen.findByRole('heading', { name: 'Page not found' });
    expect(screen.getByRole('link', { name: 'Go to search' }).getAttribute('href')).toBe('/');
  });
});
