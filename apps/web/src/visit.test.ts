import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { forgetVisit, recordActivity } from './visit.js';

const HOUR = 60 * 60 * 1000;

beforeEach(() => window.localStorage.clear());
afterEach(() => vi.restoreAllMocks());

it('starts a new visit after four quiet hours and keeps the end of the one before', () => {
  expect(recordActivity(0)).toBeNull();
  expect(recordActivity(3 * HOUR)).toBeNull();
  expect(recordActivity(10 * HOUR)).toBe(3 * HOUR);
  expect(recordActivity(12 * HOUR)).toBe(3 * HOUR);
  expect(recordActivity(30 * HOUR)).toBe(12 * HOUR);
  forgetVisit();
  expect(recordActivity(60 * HOUR)).toBeNull();
});

it('treats unreadable or blocked storage as a first visit', () => {
  window.localStorage.setItem('radar.visit', '{"active":"yesterday"}');
  expect(recordActivity(0)).toBeNull();
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('blocked');
  });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('blocked');
  });
  expect(recordActivity(0)).toBeNull();
});
