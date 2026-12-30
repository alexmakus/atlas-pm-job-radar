import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { payBar, PayMark, payPosition } from './pay.js';

afterEach(cleanup);

const pay = (pay_min: number | null, pay_max: number | null, pay_currency = 'USD') => ({
  pay_min,
  pay_max,
  pay_currency,
});

describe('the pay scale', () => {
  it('runs from $75k to $325k and holds what is beyond it at its ends', () => {
    expect([75, 100, 200, 325, 60, 900].map((k) => payPosition(k * 1000))).toEqual([
      0, 10, 50, 100, 0, 100,
    ]);
  });

  it.each([
    ['inside', pay(100_000, 200_000), { left: 10, width: 40, beyond: null }],
    ['going on above it', pay(275_000, 500_000), { left: 80, width: 20, beyond: 'right' }],
    ['wholly above it', pay(400_000, 600_000), { left: 96, width: 4, beyond: 'right' }],
    ['going on below it', pay(50_000, 100_000), { left: 0, width: 10, beyond: 'left' }],
    ['very narrow', pay(150_000, 151_000), { left: 30, width: 4, beyond: null }],
  ])('draws a range %s', (_where, posted, bar) => {
    expect(payBar(posted)).toEqual(bar);
  });

  it('marks a single amount with a dot, not a range nobody posted', () => {
    for (const posted of [pay(150_000, null), pay(null, 150_000), pay(150_000, 150_000)]) {
      expect(payBar(posted)).toBeNull();
      const { container } = render(<PayMark pay={posted} />);
      expect(container.querySelector('span')?.style.left).toBe('30%');
      cleanup();
    }
    expect(render(<PayMark pay={pay(null, null)} />).container.childElementCount).toBe(0);
  });

  it('outlines Canadian pay', () => {
    const look = (currency: string) =>
      render(<PayMark pay={pay(100_000, 200_000, currency)} />).container.innerHTML;
    expect(look('CAD')).toContain('border-2');
    expect(look('USD')).not.toContain('border-2');
  });
});
