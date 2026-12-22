import { useState } from 'react';
import { Dices, Flame, RotateCw, ShieldHalf, Sparkles, X } from 'lucide-react';
import type { ActionRollSummary } from '../../lib/action-roll';
import type { AdvantageMode } from '../../lib/dice';
import type { Combatant } from '../../types';

export function ActionRollTray({
  roll,
  combatants,
  selectedIds,
  onReroll,
  onApplyDamage,
  onDismiss,
}: {
  roll: ActionRollSummary;
  combatants: Combatant[];
  selectedIds: string[];
  onReroll: (mode: AdvantageMode) => void;
  onApplyDamage: (
    targetIds: string[],
    parts: { amount: number; type?: string }[],
    half: boolean,
  ) => void;
  onDismiss: () => void;
}) {
  const actor = combatants.find((c) => c.id === roll.actorId);
  const eligibleTargets = combatants.filter(
    (c) => c.id !== roll.actorId && c.kind !== 'lair',
  );
  // Smart default target: opposing faction that is still standing.
  const defaultTargetId =
    eligibleTargets.find(
      (c) =>
        c.hp > 0 &&
        (actor?.kind === 'pc' ? c.kind !== 'pc' : c.kind === 'pc'),
    )?.id ??
    eligibleTargets.find((c) => c.hp > 0)?.id ??
    eligibleTargets[0]?.id ??
    '';

  const [pickedTargetId, setPickedTargetId] = useState<string>('');
  const effectiveTargetId = eligibleTargets.some((c) => c.id === pickedTargetId)
    ? pickedTargetId
    : defaultTargetId;

  const hasSelection = selectedIds.length > 0;
  const targetIds = hasSelection
    ? selectedIds
    : effectiveTargetId
      ? [effectiveTargetId]
      : [];
  const halfTotal = Math.floor(roll.totalDamage / 2);

  const modes: { id: AdvantageMode; label: string }[] = [
    { id: 'dis', label: 'Dis' },
    { id: 'flat', label: 'Flat' },
    { id: 'adv', label: 'Adv' },
  ];

  return (
    <div
      className="panel-enter shrink-0 border-t border-accent/45 bg-panel/95 px-3 py-2.5 shadow-lg backdrop-blur-md sm:px-4"
      role="region"
      aria-label="Action roll result"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Dices size={15} className="shrink-0 text-accent" aria-hidden />
          <span className="truncate font-display text-sm font-semibold text-text">
            {roll.actorName}
          </span>
          <span className="text-xs text-muted">·</span>
          <span className="truncate text-xs font-medium text-accent">
            {roll.entry.name}
            {roll.routineLabel ? ` (${roll.routineLabel})` : ''}
          </span>
          {roll.hasAnyCrit && (
            <span className="inline-flex items-center gap-1 rounded border border-accent/60 bg-accent/20 px-1.5 py-0.5 font-mono-stats text-[10px] font-bold uppercase tracking-wider text-accent">
              <Sparkles size={10} aria-hidden />
              Crit
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {roll.swings.some((s) => s.attack != null) && (
            <div
              className="inline-flex overflow-hidden rounded-md border border-border bg-surface text-[11px]"
              role="group"
              aria-label="Roll mode"
            >
              {modes.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className={`px-2 py-0.5 font-medium transition-colors ${
                    roll.mode === m.id
                      ? 'bg-accent/20 text-accent'
                      : 'text-muted hover:text-text'
                  }`}
                  onClick={() => onReroll(m.id)}
                  title={`Roll with ${m.label === 'Adv' ? 'advantage' : m.label === 'Dis' ? 'disadvantage' : 'normal roll'}`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          )}
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={() => onReroll(roll.mode)}
            title="Re-roll this action"
            aria-label="Re-roll"
          >
            <RotateCw size={12} aria-hidden />
          </button>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={onDismiss}
            title="Dismiss roll"
            aria-label="Dismiss roll"
          >
            <X size={13} aria-hidden />
          </button>
        </div>
      </div>

      {/* Swings breakdown */}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {roll.swings.map((swing, idx) => (
          <div
            key={`${swing.name}-${idx}`}
            className={`inline-flex flex-wrap items-center gap-2 rounded-md border px-2.5 py-1 font-mono-stats text-xs tabular-nums ${
              swing.attack?.isCrit
                ? 'border-accent/65 bg-accent/12'
                : swing.attack?.isFumble
                  ? 'border-border/70 bg-surface/80 opacity-75'
                  : 'border-border bg-panel-2/85'
            }`}
          >
            {roll.swings.length > 1 && (
              <span className="font-sans text-[11px] font-semibold text-muted">
                {swing.name}
              </span>
            )}
            {swing.attack && (
              <span title={swing.attack.detail}>
                <span className="text-[10px] uppercase text-muted">Hit </span>
                <span
                  className={`text-sm font-bold ${
                    swing.attack.isCrit
                      ? 'text-accent'
                      : swing.attack.isFumble
                        ? 'text-muted line-through'
                        : 'text-text'
                  }`}
                >
                  {swing.attack.total}
                </span>
                <span className="ml-1 text-[10px] text-muted">
                  (d20:{swing.attack.rolls.join(',')})
                </span>
              </span>
            )}
            {swing.damageParts.length > 0 && (
              <span
                className="flex items-center gap-1"
                title={swing.damageParts.map((p) => p.detail).join(' + ')}
              >
                <span className="text-[10px] uppercase text-muted">Dmg </span>
                <span className="text-sm font-bold text-damage">
                  {swing.totalDamage}
                </span>
                <span className="text-[10px] text-muted">
                  {swing.damageParts
                    .map((p) =>
                      p.type ? `${p.amount} ${p.type}` : `${p.amount}`,
                    )
                    .join(' + ')}
                </span>
              </span>
            )}
          </div>
        ))}

        {/* Quick-apply damage controls */}
        {roll.totalDamage > 0 && targetIds.length > 0 && (
          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            {hasSelection ? (
              <span className="font-mono-stats text-[11px] font-medium text-accent">
                → {selectedIds.length} selected
              </span>
            ) : (
              <label className="inline-flex items-center gap-1 text-[11px] text-muted">
                <span>Target</span>
                <select
                  className="field max-w-[10rem] py-0.5 text-xs"
                  value={effectiveTargetId}
                  onChange={(e) => setPickedTargetId(e.target.value)}
                  aria-label="Roll damage target"
                >
                  {eligibleTargets.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} (AC {t.ac})
                    </option>
                  ))}
                </select>
              </label>
            )}
            <button
              type="button"
              className="btn btn-sm btn-danger"
              onClick={() =>
                onApplyDamage(targetIds, roll.damageByType, false)
              }
              title="Apply full rolled damage (respects resistances & immunities)"
            >
              <Flame size={12} aria-hidden />
              Apply {roll.totalDamage}
            </button>
            {halfTotal > 0 && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={() =>
                  onApplyDamage(targetIds, roll.damageByType, true)
                }
                title="Apply half damage (successful save)"
              >
                <ShieldHalf size={12} aria-hidden />½ ({halfTotal})
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
