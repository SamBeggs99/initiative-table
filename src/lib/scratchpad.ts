import { useCallback, useEffect, useState } from 'react';

/**
 * The scratchpad is an adding-machine tape for dice the DM rolls by hand.
 * Type what the dice show ("4 6 3 5", "12+3", "fire: 3 5 6 2"), press Enter,
 * and the line lands on the tape with its sum; the tape keeps a running total.
 * Nothing here rolls anything: the numbers are the DM's.
 */
export interface ScratchLine {
  id: string;
  /** Optional words before a colon: "fireball: 3 5 6" → "fireball". */
  label: string;
  /** The expression as typed, minus the label. */
  expr: string;
  value: number;
}

/**
 * Evaluate a hand-typed sum. Numbers, + − × ÷ and parentheses; numbers
 * separated only by spaces add, so "4 6 3" is 13. Returns null for anything
 * it cannot read rather than guessing.
 */
export function evaluateScratch(input: string): number | null {
  const src = input
    .replace(/[−–—]/g, '-')
    .replace(/[×xX]/g, '*')
    .replace(/÷/g, '/')
    .trim();
  if (!src) return null;

  type Tok = { t: 'num'; v: number } | { t: 'op'; v: string };
  const toks: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i]!;
    if (c === ' ' || c === '\t' || c === ',') {
      i++;
      continue;
    }
    if (/[0-9.]/.test(c)) {
      let j = i;
      while (j < src.length && /[0-9.]/.test(src[j]!)) j++;
      const v = Number(src.slice(i, j));
      if (!Number.isFinite(v)) return null;
      // Two numbers in a row (or a number after ")") means "add them".
      const prev = toks[toks.length - 1];
      if (prev && (prev.t === 'num' || prev.v === ')')) toks.push({ t: 'op', v: '+' });
      toks.push({ t: 'num', v });
      i = j;
      continue;
    }
    if ('+-*/()'.includes(c)) {
      const prev = toks[toks.length - 1];
      if (c === '(' && prev && (prev.t === 'num' || prev.v === ')')) {
        toks.push({ t: 'op', v: '+' });
      }
      toks.push({ t: 'op', v: c });
      i++;
      continue;
    }
    return null;
  }

  let pos = 0;
  const peek = () => toks[pos];
  // expr := term (('+'|'-') term)*
  const expr = (): number | null => {
    let left = term();
    if (left == null) return null;
    for (let p = peek(); p && p.t === 'op' && (p.v === '+' || p.v === '-'); p = peek()) {
      pos++;
      const right = term();
      if (right == null) return null;
      left = p.v === '+' ? left + right : left - right;
    }
    return left;
  };
  // term := unary (('*'|'/') unary)*
  const term = (): number | null => {
    let left = unary();
    if (left == null) return null;
    for (let p = peek(); p && p.t === 'op' && (p.v === '*' || p.v === '/'); p = peek()) {
      pos++;
      const right = unary();
      if (right == null) return null;
      if (p.v === '/') {
        if (right === 0) return null;
        left = left / right;
      } else {
        left = left * right;
      }
    }
    return left;
  };
  const unary = (): number | null => {
    const p = peek();
    if (p && p.t === 'op' && (p.v === '-' || p.v === '+')) {
      pos++;
      const v = unary();
      return v == null ? null : p.v === '-' ? -v : v;
    }
    return atom();
  };
  const atom = (): number | null => {
    const p = peek();
    if (!p) return null;
    if (p.t === 'num') {
      pos++;
      return p.v;
    }
    if (p.v === '(') {
      pos++;
      const v = expr();
      const close = peek();
      if (v == null || !close || close.v !== ')') return null;
      pos++;
      return v;
    }
    return null;
  };

  const result = expr();
  if (result == null || pos !== toks.length) return null;
  // Keep tidy: dice sums are whole, but halves and averages should not show 13.000000001.
  return Math.round(result * 100) / 100;
}

/** Split "label: expr" — a label is only taken when the part before the colon has a letter. */
export function parseScratchLine(input: string): { label: string; expr: string } {
  const m = /^([^:]*[A-Za-z][^:]*):(.*)$/.exec(input);
  if (m) return { label: m[1]!.trim(), expr: m[2]!.trim() };
  return { label: '', expr: input.trim() };
}

export function scratchTotal(lines: readonly ScratchLine[]): number {
  return Math.round(lines.reduce((s, l) => s + l.value, 0) * 100) / 100;
}

const STORAGE_KEY = 'dmmt.scratchpad';

export function parseStoredScratch(raw: string | null): ScratchLine[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw) as unknown;
    if (!Array.isArray(v)) return [];
    return v.filter(
      (l): l is ScratchLine =>
        !!l &&
        typeof l === 'object' &&
        typeof (l as ScratchLine).id === 'string' &&
        typeof (l as ScratchLine).expr === 'string' &&
        typeof (l as ScratchLine).value === 'number' &&
        Number.isFinite((l as ScratchLine).value),
    ).map((l) => ({ ...l, label: typeof l.label === 'string' ? l.label : '' }));
  } catch {
    return [];
  }
}

/** The tape, kept on this device so a reload mid-fireball does not lose it. */
export function useScratchpad(): [ScratchLine[], (next: ScratchLine[]) => void] {
  const [lines, setLines] = useState<ScratchLine[]>(() => {
    try {
      return parseStoredScratch(window.localStorage.getItem(STORAGE_KEY));
    } catch {
      return [];
    }
  });
  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(lines));
    } catch {
      // Private mode or full storage: the tape still works, it just forgets.
    }
  }, [lines]);
  const set = useCallback((next: ScratchLine[]) => setLines(next), []);
  return [lines, set];
}
