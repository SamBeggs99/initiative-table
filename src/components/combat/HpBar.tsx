import { hpBarTone } from '../../lib/combat';
import type { Combatant } from '../../types';

const TONE_FILL: Record<string, string> = {
  green: 'linear-gradient(90deg, color-mix(in srgb, var(--color-heal) 82%, black), var(--color-heal))',
  amber: 'linear-gradient(90deg, color-mix(in srgb, var(--color-amber) 82%, black), var(--color-amber))',
  red: 'linear-gradient(90deg, color-mix(in srgb, var(--color-damage) 82%, black), var(--color-damage))',
};

export function HpBar({ combatant }: { combatant: Combatant }) {
  const tone = hpBarTone(combatant);
  const pct =
    combatant.maxHp > 0
      ? Math.max(0, Math.min(100, (combatant.hp / combatant.maxHp) * 100))
      : 0;
  const tempPct =
    combatant.maxHp > 0 && combatant.tempHp > 0
      ? Math.max(0, Math.min(100 - pct, (combatant.tempHp / combatant.maxHp) * 100))
      : 0;

  return (
    <div className="hp-track" aria-hidden>
      <div
        className="hp-fill"
        style={{
          width: `${pct}%`,
          background: TONE_FILL[tone] ?? 'var(--color-border)',
        }}
      />
      {tempPct > 0 && (
        <div
          className="hp-fill bg-accent/80"
          style={{ width: `${tempPct}%` }}
        />
      )}
    </div>
  );
}
