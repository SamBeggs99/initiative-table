import { describe, expect, it, vi, afterEach } from 'vitest';
import { describeHpEntry, parseHpEntry, resolveHpEntry } from './hp-entry';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('parseHpEntry', () => {
  it('reads blank as "leave it to the campaign setting"', () => {
    expect(parseHpEntry('')).toEqual({ kind: 'default' });
    expect(parseHpEntry('   ')).toEqual({ kind: 'default' });
  });

  it('takes a plain number as the hit points the DM rolled', () => {
    expect(parseHpEntry('47')).toEqual({ kind: 'fixed', value: 47 });
    expect(parseHpEntry(' 8 ')).toEqual({ kind: 'fixed', value: 8 });
  });

  it('rejects zero and negative totals — nothing enters a fight dead', () => {
    expect(parseHpEntry('0')).toBeNull();
    expect(parseHpEntry('-5')).toBeNull();
  });

  it('keeps a dice expression as dice, to roll later', () => {
    expect(parseHpEntry('8d10+16')).toEqual({ kind: 'rolled', expr: '8d10+16' });
    expect(parseHpEntry('2d8')).toEqual({ kind: 'rolled', expr: '2d8' });
  });

  it('refuses text that is neither, rather than guessing', () => {
    expect(parseHpEntry('lots')).toBeNull();
    expect(parseHpEntry('d')).toBeNull();
    expect(parseHpEntry('47 or so')).toBeNull();
  });
});

describe('resolveHpEntry', () => {
  it('hands back the fallback when nothing was typed', () => {
    expect(resolveHpEntry({ kind: 'default' }, 22)).toBe(22);
  });

  it('uses the typed number as-is', () => {
    expect(resolveHpEntry({ kind: 'fixed', value: 47 }, 22)).toBe(47);
  });

  it('rolls afresh on every call, so a pack is not eight clones', () => {
    const entry = parseHpEntry('8d10+16');
    expect(entry).toEqual({ kind: 'rolled', expr: '8d10+16' });

    const totals = new Set<number>();
    for (let i = 0; i < 40; i++) totals.add(resolveHpEntry(entry!, 1));
    expect(totals.size).toBeGreaterThan(1);
    for (const n of totals) {
      expect(n).toBeGreaterThanOrEqual(24);
      expect(n).toBeLessThanOrEqual(96);
    }
  });

  it('never drops a creature below 1 hit point', () => {
    expect(resolveHpEntry({ kind: 'fixed', value: 1 }, 10)).toBe(1);
    // A punishing expression still leaves something standing.
    for (let i = 0; i < 20; i++) {
      expect(resolveHpEntry({ kind: 'rolled', expr: '1d4-10' }, 7)).toBe(1);
    }
  });
});

describe('describeHpEntry', () => {
  it('says plainly that one number covers the whole pack', () => {
    expect(describeHpEntry({ kind: 'fixed', value: 12 }, 4)).toContain('all 4 the same');
  });

  it('says plainly that dice are rolled per creature', () => {
    expect(describeHpEntry({ kind: 'rolled', expr: '2d8+2' }, 4)).toContain(
      'each of the 4',
    );
  });

  it('flags unparseable text instead of staying silent', () => {
    expect(describeHpEntry(null, 1)).toMatch(/not a number or a dice/i);
  });
});
