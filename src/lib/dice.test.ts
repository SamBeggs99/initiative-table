import { describe, expect, it } from 'vitest';
import {
  averageOf,
  maxOf,
  resolveDamageExpr,
  rollExpression,
  rollWithAdvantage,
} from './dice';

describe('rollExpression', () => {
  it('parses NdM+K forms', () => {
    const r = rollExpression('2d6+3');
    expect(r.rolls).toHaveLength(2);
    expect(r.rolls.every((n) => n >= 1 && n <= 6)).toBe(true);
    expect(r.total).toBe(r.rolls[0]! + r.rolls[1]! + 3);
    expect(r.detail).toContain('2d6');
  });

  it('parses bare d20', () => {
    const r = rollExpression('d20');
    expect(r.rolls).toHaveLength(1);
    expect(r.rolls[0]).toBeGreaterThanOrEqual(1);
    expect(r.rolls[0]).toBeLessThanOrEqual(20);
    expect(r.total).toBe(r.rolls[0]);
  });

  it('parses subtraction', () => {
    const r = rollExpression('8d6-2');
    expect(r.rolls).toHaveLength(8);
    expect(r.total).toBe(r.rolls.reduce((a, b) => a + b, 0) - 2);
  });

  it('rejects above 200 dice', () => {
    expect(() => rollExpression('201d6')).toThrow(/200/);
  });
});

describe('rollWithAdvantage', () => {
  it('returns a d20 + mod result with mode', () => {
    const flat = rollWithAdvantage(3, 'flat');
    expect(flat.rolls).toHaveLength(1);
    expect(flat.total).toBe(flat.rolls[0]! + 3);

    const adv = rollWithAdvantage(0, 'adv');
    expect(adv.rolls).toHaveLength(2);
    expect(adv.total).toBe(Math.max(adv.rolls[0]!, adv.rolls[1]!));

    const dis = rollWithAdvantage(2, 'dis');
    expect(dis.rolls).toHaveLength(2);
    expect(dis.total).toBe(Math.min(dis.rolls[0]!, dis.rolls[1]!) + 2);
  });
});

describe('averageOf', () => {
  it('averages hit dice expressions', () => {
    expect(averageOf('18d10+36')).toBe(135);
    expect(averageOf('2d6')).toBe(7);
    expect(averageOf('d8+2')).toBe(6.5);
  });

  it('rejects above 200 dice', () => {
    expect(() => averageOf('201d4')).toThrow(/200/);
  });
});

describe('resolveDamageExpr', () => {
  it('accepts a flat number', () => {
    expect(resolveDamageExpr('8')).toEqual({
      total: 8,
      rolls: [8],
      detail: '8',
    });
  });

  it('rolls a dice expression', () => {
    const r = resolveDamageExpr('2d6+3');
    expect(r.total).toBeGreaterThanOrEqual(5);
    expect(r.total).toBeLessThanOrEqual(15);
    expect(r.rolls).toHaveLength(2);
  });

  it('rejects empty', () => {
    expect(() => resolveDamageExpr('  ')).toThrow(/Empty/);
  });
});

describe('multi-term expressions', () => {
  it('sums several dice terms and a modifier', () => {
    // A smite: 1d8 weapon + 2d8 radiant + 4. Range 7..28.
    for (let i = 0; i < 100; i++) {
      const r = rollExpression('1d8+2d8+4');
      expect(r.total).toBeGreaterThanOrEqual(7);
      expect(r.total).toBeLessThanOrEqual(28);
      expect(r.rolls).toHaveLength(3);
    }
  });

  it('handles a subtracted die', () => {
    for (let i = 0; i < 50; i++) {
      const r = rollExpression('10-1d4');
      expect(r.total).toBeGreaterThanOrEqual(6);
      expect(r.total).toBeLessThanOrEqual(9);
    }
  });

  it('combines modifiers on either side', () => {
    for (let i = 0; i < 50; i++) {
      const r = rollExpression('2+1d4+3');
      expect(r.total).toBeGreaterThanOrEqual(6);
      expect(r.total).toBeLessThanOrEqual(9);
    }
  });

  it('averages a multi-term expression', () => {
    expect(averageOf('1d8+2d8+4')).toBe(17.5);
    expect(averageOf('10-1d4')).toBe(7.5);
  });

  it('reports the maximum', () => {
    expect(maxOf('1d8+2d8+4')).toBe(28);
    expect(maxOf('2d6')).toBe(12);
  });

  it('still enforces the 200-dice ceiling across all terms', () => {
    expect(() => rollExpression('150d6+150d6')).toThrow(/200 dice/);
  });

  it('rejects junk rather than silently ignoring it', () => {
    for (const bad of ['2d6 orcs', 'd', '2d', 'fireball', '2d6++3', '']) {
      expect(() => rollExpression(bad)).toThrow();
    }
  });

  it('shows every term in the detail string', () => {
    const r = rollExpression('1d8+2d8+4');
    expect(r.detail).toContain('1d8');
    expect(r.detail).toContain('2d8');
    expect(r.detail).toContain('+4');
    expect(r.detail).toContain(`=${r.total}`);
  });
});

describe('crit dice doubling', () => {
  it('doubles every dice term and leaves the modifier', () => {
    // 1d8+2d8+4 → 2d8+4d8+4, i.e. 6 dice and the same +4.
    for (let i = 0; i < 50; i++) {
      const r = rollExpression('1d8+2d8+4', { critDoubleDice: true });
      expect(r.rolls).toHaveLength(6);
      expect(r.total).toBeGreaterThanOrEqual(10);
      expect(r.total).toBeLessThanOrEqual(52);
    }
  });
});

describe('missing operators between terms (regressions)', () => {
  it('rejects terms that are not joined by + or -', () => {
    expect(() => rollExpression('2d6 3')).toThrow(/Invalid/);
    expect(() => rollExpression('1d8 1d6')).toThrow(/Invalid/);
    expect(() => rollExpression('1d6d6')).toThrow(/Invalid/);
  });

  it('still accepts spaced and signed forms', () => {
    expect(maxOf('1d4-1')).toBe(3);
    expect(maxOf('1d4 - 1')).toBe(3);
    expect(maxOf('2d6 + 3')).toBe(15);
    expect(maxOf('+5')).toBe(5);
    expect(maxOf('1d4 − 1')).toBe(3);
  });
});
