import { describe, expect, it } from 'vitest';
import {
  DND5E_CURRENCY,
  PF2E_CURRENCY,
  coinParts,
  formatCoins,
  modifierLabel,
  parseCoins,
  scalePrice,
} from './currency';

describe('parseCoins', () => {
  it('reads a plain coin price', () => {
    expect(parseCoins('15 gp', DND5E_CURRENCY)).toBe(1500);
    expect(parseCoins('15gp', DND5E_CURRENCY)).toBe(1500);
    expect(parseCoins('  2 SP ', DND5E_CURRENCY)).toBe(20);
  });

  it('adds up a mixed price', () => {
    expect(parseCoins('2 gp 5 sp', DND5E_CURRENCY)).toBe(250);
    expect(parseCoins('1pp 2gp 3sp 4cp', DND5E_CURRENCY)).toBe(1234);
  });

  it('treats a bare number as the primary coin', () => {
    expect(parseCoins('12', DND5E_CURRENCY)).toBe(1200);
  });

  it('accepts thousands separators and fractions', () => {
    expect(parseCoins('1,200 gp', DND5E_CURRENCY)).toBe(120000);
    expect(parseCoins('0.5 gp', DND5E_CURRENCY)).toBe(50);
  });

  it('returns null for prose and for typos, rather than a wrong number', () => {
    expect(parseCoins('ask the smith', DND5E_CURRENCY)).toBeNull();
    expect(parseCoins('50 ggp', DND5E_CURRENCY)).toBeNull();
    expect(parseCoins('15 gp or so', DND5E_CURRENCY)).toBeNull();
    expect(parseCoins('', DND5E_CURRENCY)).toBeNull();
  });

  it('knows electrum in 5e and not in Pathfinder', () => {
    expect(parseCoins('2 ep', DND5E_CURRENCY)).toBe(100);
    expect(parseCoins('2 ep', PF2E_CURRENCY)).toBeNull();
  });
});

describe('formatCoins', () => {
  it('reads non-finite amounts as zero', () => {
    expect(formatCoins(Number.NaN, DND5E_CURRENCY)).toBe('0 gp');
    expect(formatCoins(Infinity, DND5E_CURRENCY)).toBe('0 gp');
    expect(formatCoins(-Infinity, DND5E_CURRENCY)).toBe('0 gp');
  });

  it('writes copper back out largest coin first', () => {
    expect(formatCoins(250, DND5E_CURRENCY)).toBe('2 gp 5 sp');
    expect(formatCoins(1234, DND5E_CURRENCY)).toBe('12 gp 3 sp 4 cp');
  });

  it('quotes prices in gold, not in the coins nobody prices in', () => {
    // A price typed off a book comes back the way it was typed.
    expect(formatCoins(1500, DND5E_CURRENCY)).toBe('15 gp');
    expect(formatCoins(150, DND5E_CURRENCY)).toBe('1 gp 5 sp');
    expect(coinParts(1500, DND5E_CURRENCY).map((p) => p.coin.abbr)).toEqual([
      'gp',
    ]);
  });

  it('still reads a hoard written in platinum', () => {
    expect(parseCoins('3 pp', DND5E_CURRENCY)).toBe(3000);
    expect(formatCoins(3000, DND5E_CURRENCY)).toBe('30 gp');
  });

  it('says zero rather than nothing at all', () => {
    expect(formatCoins(0, DND5E_CURRENCY)).toBe('0 gp');
  });

  it('round-trips a parsed price', () => {
    const cp = parseCoins('3 gp 7 sp 2 cp', PF2E_CURRENCY)!;
    expect(formatCoins(cp, PF2E_CURRENCY)).toBe('3 gp 7 sp 2 cp');
  });
});

describe('scalePrice', () => {
  it('haggles in whole copper', () => {
    expect(scalePrice(1500, 1.15)).toBe(1725);
    expect(scalePrice(255, 0.5)).toBe(128);
  });

  it('never turns a discount into a refund', () => {
    expect(scalePrice(1500, 0)).toBe(0);
    expect(scalePrice(1500, -2)).toBe(1500);
  });
});

describe('modifierLabel', () => {
  it('reads as a percentage either way', () => {
    expect(modifierLabel(1)).toBe('list price');
    expect(modifierLabel(1.2)).toBe('+20%');
    expect(modifierLabel(0.9)).toBe('−10%');
  });
});
