import { describe, expect, it } from 'vitest';
import { CA_PROVINCES, US_STATES } from './location.js';
import { parseLocation } from './places.js';
import { PLACES } from './search.js';

describe('PLACES', () => {
  const values = PLACES.map((p) => p.value);

  it('has every state, province and hub once', () => {
    expect(new Set(values).size).toBe(values.length);
    expect(new Set(PLACES.map((p) => p.label)).size).toBe(values.length);
    for (const code of Object.keys({ ...US_STATES, ...CA_PROVINCES })) {
      expect(values).toContain(code);
    }
    for (const city of ['Toronto', 'Vancouver', 'Montreal', 'Ottawa', 'Waterloo', 'Calgary']) {
      expect(values).toContain(parseLocation(`${city}, Canada`).ca_hub);
    }
  });

  it('names states so that they are not taken for cities', () => {
    const label = (value: string) => PLACES.find((p) => p.value === value)?.label;
    expect(label('NY')).toBe('New York State');
    expect(label('DC')).toBe('Washington, DC');
    expect(label('PE')).toBe('Prince Edward Island');
  });
});
