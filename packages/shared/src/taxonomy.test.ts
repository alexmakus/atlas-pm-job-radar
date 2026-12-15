import { describe, expect, it } from 'vitest';
import { LEVELS, PHILLY_METRO_COUNTIES, isFamily, isLevel, isPlatform } from './taxonomy.js';

describe('taxonomy', () => {
  it('has the nine PRD levels in order', () => {
    expect(LEVELS).toHaveLength(9);
    expect(LEVELS[0]).toBe('apm');
    expect(LEVELS.at(-1)).toBe('head_cpo');
  });

  it('guards levels and families', () => {
    expect(isLevel('director')).toBe(true);
    expect(isLevel('intern')).toBe(false);
    expect(isFamily('tpm')).toBe(true);
    expect(isFamily('program')).toBe(false);
  });

  it('accepts known and custom platforms only', () => {
    expect(isPlatform('workday')).toBe(true);
    expect(isPlatform('custom:penn-medicine')).toBe(true);
    expect(isPlatform('custom:')).toBe(false);
    expect(isPlatform('indeed')).toBe(false);
  });

  it('defines the nine Philly metro counties', () => {
    const total = Object.values(PHILLY_METRO_COUNTIES).flat().length;
    expect(total).toBe(9);
  });
});
