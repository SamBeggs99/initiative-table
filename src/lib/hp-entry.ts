import { averageOf, rollExpression } from './dice';

/**
 * The HP box on the add-to-combat dialog.
 *
 * A DM who wants to pick the hit points does it in one of two ways, and both
 * deserve the same box. Either they rolled the dice on the table and want to
 * type `47`, or they want the app to roll — and when eight goblins come in at
 * once, "roll" has to mean eight separate rolls, not one number stamped onto
 * eight copies. So a plain number is taken literally and a dice expression is
 * re-rolled per copy. Blank keeps whatever the campaign's HP setting says.
 */
export type HpEntry =
  | { kind: 'default' }
  | { kind: 'fixed'; value: number }
  | { kind: 'rolled'; expr: string };

/** `null` means "typed, but not something we can use yet". */
export function parseHpEntry(raw: string): HpEntry | null {
  const text = raw.trim();
  if (!text) return { kind: 'default' };

  if (/^\d+$/.test(text)) {
    const value = Number(text);
    return value > 0 ? { kind: 'fixed', value } : null;
  }

  // Anything with a die in it goes to the dice parser, which is the authority
  // on what it accepts. A throw here is just "not valid yet" — the DM is very
  // likely still typing.
  if (!/\d\s*d\s*\d/i.test(text)) return null;
  try {
    rollExpression(text);
    return { kind: 'rolled', expr: text };
  } catch {
    return null;
  }
}

/** One creature's hit points. Call once per copy — `rolled` rerolls each time. */
export function resolveHpEntry(entry: HpEntry, fallback: number): number {
  if (entry.kind === 'fixed') return Math.max(1, entry.value);
  if (entry.kind === 'rolled') {
    try {
      return Math.max(1, rollExpression(entry.expr).total);
    } catch {
      return fallback;
    }
  }
  return fallback;
}

/** The hint under the box: what this entry will do, in words. */
export function describeHpEntry(entry: HpEntry | null, quantity: number): string {
  if (entry == null) return 'Not a number or a dice expression yet.';
  if (entry.kind === 'default') return 'Blank — uses the campaign HP setting.';
  if (entry.kind === 'fixed') {
    return quantity > 1
      ? `${entry.value} HP each, all ${quantity} the same.`
      : `${entry.value} HP.`;
  }
  const avg = Math.floor(averageOf(entry.expr));
  return quantity > 1
    ? `Rolled separately for each of the ${quantity} — about ${avg} HP apiece.`
    : `Rolled on add — about ${avg} HP.`;
}
