/**
 * The pure rules behind the numeric inputs in components/ui/NumberField.tsx,
 * kept apart from the components so they can be tested and so the component
 * file exports only components (fast refresh needs that).
 */

/** Digits, at most one leading sign, at most one decimal point. */
export const PARTIAL_NUMBER = /^[+-]?\d*\.?\d*$/;

/**
 * Drop a leading zero the moment a real digit lands behind it.
 *
 * These fields default to 0, so the overwhelmingly common action is 'replace
 * the 0 with a real number' — and waiting until blur to tidy it up is what the
 * original bug looked like from the user's side. '0' on its own and '0.5' are
 * left alone; there is no integer stat where a leading zero means anything.
 */
export function stripLeadingZeros(raw: string): string {
  return raw.replace(/^([+-]?)0+(?=\d)/, '$1');
}

/** '' and a lone sign are legal *while typing*. */
export function parseNumeric(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === '' || trimmed === '-' || trimmed === '+') return null;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : null;
}

/**
 * Mid-typing clamp: ceiling only.
 *
 * Applying `min` on every keystroke fights the user building a number up. With
 * `min={1}`, typing the 0 of "10" snapped straight to 1 and the next keystroke
 * landed on the wrong value — the same class of bug this component exists to
 * kill. The floor is applied when the value settles instead. The ceiling is
 * safe to apply live, because digits are typed left to right and a number only
 * grows.
 */
export function clampWhileTyping(n: number, max?: number): number {
  return max != null ? Math.min(max, n) : n;
}


/** Apply both bounds; used once the value settles. */
export function clampTo(n: number, min?: number, max?: number): number {
  let out = n;
  if (min != null) out = Math.max(min, out);
  if (max != null) out = Math.min(max, out);
  return out;
}
