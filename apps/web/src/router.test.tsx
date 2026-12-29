import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthClient } from './auth.js';
import { createAppRouter, parseSearch, stringifySearch } from './router.js';

beforeEach(() => {
  window.scrollTo = vi.fn();
});
afterEach(cleanup);

function open(address: string) {
  const history = createMemoryHistory({ initialEntries: [address] });
  const context = { auth: {} as AuthClient, email: 'member@example.com' };
  render(<RouterProvider router={createAppRouter(context, history)} />);
  return history;
}

describe('addresses', () => {
  it('stay readable and unchanged after a round trip', () => {
    for (const search of ['?where=philly&level=senior,director&pay=175000', '?q=a%26b+c', '']) {
      expect(stringifySearch(parseSearch(search))).toBe(search);
    }
  });

  it('are not rewritten when the app opens', async () => {
    const history = open('/?level=senior,director&pay=175000');
    await screen.findByRole('heading', { name: 'Search' });
    expect(history.location.href).toBe('/?level=senior,director&pay=175000');
  });
});

describe('pages', () => {
  it('marks the current page in the header', async () => {
    open('/');
    fireEvent.click(await screen.findByRole('link', { name: 'Account' }));
    await screen.findByRole('heading', { name: 'Account' });
    expect(screen.getByRole('link', { name: 'Account' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('link', { name: 'Search' }).getAttribute('aria-current')).toBeNull();
    expect(document.title).toBe('Account | Atlas PM Job Radar');
  });

  it('offers a way back from an unknown address', async () => {
    open('/nothing-here');
    await screen.findByRole('heading', { name: 'Page not found' });
    expect(screen.getByRole('link', { name: 'Go to search' }).getAttribute('href')).toBe('/');
  });
});
