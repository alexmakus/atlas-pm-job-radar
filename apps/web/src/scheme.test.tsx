import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { startScheme } from './scheme.js';
import { SchemeSwitch } from './SchemeSwitch.js';
import { open } from './testing.js';

const shown = () => document.documentElement.dataset.scheme;
const option = (name: string) => screen.getByRole<HTMLInputElement>('radio', { name });

beforeEach(() => {
  window.localStorage.clear();
  startScheme();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('starts in colour', () => {
  render(<SchemeSwitch />);
  expect(shown()).toBe('colour');
  expect(option('Colour').checked).toBe(true);
  expect(option('Mono').checked).toBe(false);
});

it('switches, and remembers the choice', () => {
  render(<SchemeSwitch />);
  fireEvent.click(option('Mono'));
  expect(shown()).toBe('mono');
  expect(option('Mono').checked).toBe(true);

  // The next visit.
  delete document.documentElement.dataset.scheme;
  startScheme();
  expect(shown()).toBe('mono');
  fireEvent.click(option('Colour'));
  startScheme();
  expect(shown()).toBe('colour');
});

it('ignores anything else that was stored', () => {
  window.localStorage.setItem('radar.scheme', 'neon');
  startScheme();
  expect(shown()).toBe('colour');
});

it('still switches when storage is blocked', () => {
  const blocked = () => {
    throw new DOMException('denied', 'SecurityError');
  };
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked);
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked);
  startScheme();
  expect(shown()).toBe('colour');
  render(<SchemeSwitch />);
  fireEvent.click(option('Mono'));
  expect(shown()).toBe('mono');
  expect(option('Mono').checked).toBe(true);
});

it('follows a change made in another tab', () => {
  render(<SchemeSwitch />);
  window.localStorage.setItem('radar.scheme', 'mono');
  act(() => void window.dispatchEvent(new StorageEvent('storage', { key: 'radar.scheme' })));
  expect(option('Mono').checked).toBe(true);
});

it('is in the header and on the account page, and both agree', async () => {
  open('/account');
  await screen.findByRole('heading', { name: 'Account' });
  const [header, page] = screen.getAllByRole('group', { name: 'Colour scheme' });
  if (!header || !page) throw new Error('Expected two switches');
  fireEvent.click(within(page).getByRole('radio', { name: 'Mono' }));
  expect(within(header).getByRole<HTMLInputElement>('radio', { name: 'Mono' }).checked).toBe(true);
});
