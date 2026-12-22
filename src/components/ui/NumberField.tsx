import { useState, type InputHTMLAttributes } from 'react';
import {
  PARTIAL_NUMBER,
  clampTo,
  clampWhileTyping,
  parseNumeric,
  stripLeadingZeros,
} from '../../lib/number-field';

/**
 * Numeric inputs that show what the number actually is without `<input type="number">`
 * quirks (stale leading zeros, broken empty states, broken negative typing).
 */

type PassThrough = Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'value' | 'onChange' | 'min' | 'max' | 'type'
>;

interface EditSession {
  text: string;
  dirty: boolean;
}

/**
 * A required number. Empty settles back to 0 (or `min`) on blur.
 */
export function NumberField({
  value,
  onChange,
  onCommit,
  min,
  max,
  allowEmpty = false,
  ...rest
}: {
  value: number;
  onChange: (next: number) => void;
  /** Fires on blur / Enter with the settled value. */
  onCommit?: (next: number) => void;
  min?: number;
  max?: number;
  /** Render an empty box for 0 rather than "0" (optional bonuses). */
  allowEmpty?: boolean;
} & PassThrough) {
  const display = allowEmpty && value === 0 ? '' : String(value);
  const [session, setSession] = useState<EditSession | null>(null);
  const text = session ? session.text : display;

  /** Commit the typed text. `leaving` is a blur: Enter keeps the box focused. */
  const settle = (leaving: boolean) => {
    if (!session) return;
    if (!session.dirty) {
      if (leaving) setSession(null);
      return;
    }
    const parsed = parseNumeric(session.text);
    const next = clampTo(parsed ?? 0, min, max);
    const nextText = allowEmpty && next === 0 ? '' : String(next);
    setSession(leaving ? null : { text: nextText, dirty: false });
    onChange(next);
    onCommit?.(next);
  };

  return (
    <input
      {...rest}
      type="text"
      inputMode="numeric"
      value={text}
      onFocus={(e) => {
        setSession({ text: display, dirty: true });
        rest.onFocus?.(e);
      }}
      onChange={(e) => {
        const raw = e.target.value;
        if (!PARTIAL_NUMBER.test(raw)) return;
        const tidy = stripLeadingZeros(raw);
        setSession({ text: tidy, dirty: true });
        onChange(clampWhileTyping(parseNumeric(tidy) ?? 0, max));
      }}
      onBlur={(e) => {
        settle(true);
        rest.onBlur?.(e);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') settle(false);
        rest.onKeyDown?.(e);
      }}
    />
  );
}

/**
 * A number where blank is a real, distinct state — an un-rolled initiative, a
 * condition with no expiry. Empty emits `null` rather than collapsing to 0.
 */
export function NullableNumberField({
  value,
  onChange,
  onCommit,
  min,
  max,
  ...rest
}: {
  value: number | null;
  onChange: (next: number | null) => void;
  onCommit?: (next: number | null) => void;
  min?: number;
  max?: number;
} & PassThrough) {
  const display = value == null ? '' : String(value);
  const [session, setSession] = useState<EditSession | null>(null);
  const text = session ? session.text : display;

  /** Commit the typed text. `leaving` is a blur: Enter keeps the box focused. */
  const settle = (leaving: boolean) => {
    if (!session) return;
    if (!session.dirty) {
      if (leaving) setSession(null);
      return;
    }
    const parsed = parseNumeric(session.text);
    const next = parsed == null ? null : clampTo(parsed, min, max);
    const nextText = next == null ? '' : String(next);
    setSession(leaving ? null : { text: nextText, dirty: false });
    onChange(next);
    onCommit?.(next);
  };

  return (
    <input
      {...rest}
      type="text"
      inputMode="numeric"
      value={text}
      onFocus={(e) => {
        setSession({ text: display, dirty: true });
        rest.onFocus?.(e);
      }}
      onChange={(e) => {
        const raw = e.target.value;
        if (!PARTIAL_NUMBER.test(raw)) return;
        const tidy = stripLeadingZeros(raw);
        setSession({ text: tidy, dirty: true });
        const parsed = parseNumeric(tidy);
        onChange(parsed == null ? null : clampWhileTyping(parsed, max));
      }}
      onBlur={(e) => {
        settle(true);
        rest.onBlur?.(e);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') settle(false);
        rest.onKeyDown?.(e);
      }}
    />
  );
}
