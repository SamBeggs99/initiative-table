import { type CSSProperties } from 'react';
import { hitEffect, type HitEffectSpec } from '../../lib/hit-effects';

/**
 * The light-and-motion layer for one hit on one combat row.
 *
 * Sits over `.row-combat` (pointer-events: none) and animates GPU-composited
 * `transform` and `opacity` layers: a vivid tinted wash, an inner rim flare,
 * damage-type particles/strikes, and an optional floating combat text callout
 * (e.g. "−14", "+10", "+8 TMP", "SLAIN").
 *
 * The `key` the caller passes restarts every layer cleanly when consecutive
 * hits land on the same combatant.
 */
export function HitEffect({
  type,
  label,
  /** Overrides the resolved spec. The gallery uses this to force a motion. */
  spec: override,
}: {
  type?: string;
  /** Floating combat text badge shown briefly on the row (e.g. "−14", "+8"). */
  label?: string;
  spec?: HitEffectSpec;
}) {
  const spec = override ?? hitEffect(type);
  const { kind, motion, color, particles, durationMs, emphatic } = spec;

  const style = {
    '--fx': color,
    '--fx-ms': `${durationMs}ms`,
  } as CSSProperties;

  const badgeText =
    label ??
    (kind === 'crit'
      ? 'CRIT!'
      : kind === 'slain'
        ? 'SLAIN'
        : kind === 'downed'
          ? 'DOWNED'
          : kind === 'revive'
            ? 'REVIVED'
            : undefined);

  return (
    <div
      className={`hit-fx hit-fx-${motion}${emphatic ? ' hit-fx-emphatic' : ''}`}
      style={style}
      aria-hidden
    >
      {/* Tinted full-row wash + bright impact rim flare */}
      <span className="hit-fx-wash" />
      <span className="hit-fx-rim" />

      {particles > 0 &&
        Array.from({ length: particles }, (_, i) => (
          <span
            key={i}
            className="hit-fx-bit"
            style={
              {
                '--i': i,
                '--n': particles,
              } as CSSProperties
            }
          />
        ))}

      {badgeText && (
        <span className="hit-fx-callout font-mono-stats">{badgeText}</span>
      )}
    </div>
  );
}
