import { describe, expect, it } from 'vitest';
import {
  evaluateScratch,
  parseScratchLine,
  parseStoredScratch,
  scratchTotal,
} from './scratchpad';

describe('evaluateScratch', () => {
  it('adds numbers separated by spaces', () => {
    expect(evaluateScratch('4 6 3 5')).toBe(18);
    expect(evaluateScratch('12')).toBe(12);
    expect(evaluateScratch('3, 5, 6')).toBe(14);
  });

  it('handles operators and precedence', () => {
    expect(evaluateScratch('4+6+3 + 5')).toBe(18);
    expect(evaluateScratch('20 - 3')).toBe(17);
    expect(evaluateScratch('2 + 3 * 4')).toBe(14);
    expect(evaluateScratch('(4 + 6) * 2')).toBe(20);
    expect(evaluateScratch('27 / 2')).toBe(13.5);
    expect(evaluateScratch('3x2')).toBe(6);
    expect(evaluateScratch('-5')).toBe(-5);
    expect(evaluateScratch('4 6 -1')).toBe(9);
  });

  it('refuses what it cannot read', () => {
    expect(evaluateScratch('')).toBeNull();
    expect(evaluateScratch('abc')).toBeNull();
    expect(evaluateScratch('4 +')).toBeNull();
    expect(evaluateScratch('(4')).toBeNull();
    expect(evaluateScratch('4 / 0')).toBeNull();
  });
});

describe('parseScratchLine', () => {
  it('takes a label before a colon', () => {
    expect(parseScratchLine('fireball: 3 5 6')).toEqual({
      label: 'fireball',
      expr: '3 5 6',
    });
  });
  it('leaves a bare expression alone', () => {
    expect(parseScratchLine('3 5 6')).toEqual({ label: '', expr: '3 5 6' });
  });
});

describe('scratch storage and total', () => {
  it('drops malformed lines', () => {
    const raw = JSON.stringify([
      { id: 'a', label: 'x', expr: '1 2', value: 3 },
      { id: 'b', expr: '4', value: 'nope' },
      null,
    ]);
    const lines = parseStoredScratch(raw);
    expect(lines).toHaveLength(1);
    expect(scratchTotal(lines)).toBe(3);
    expect(parseStoredScratch('not json')).toEqual([]);
  });
});
