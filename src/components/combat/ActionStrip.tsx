import { formatEntryDamageLine } from '../../lib/damage-types';
import { formatEntryOffense } from '../../lib/parse';
import {
  formatRoutine,
  multiattackRoutine,
  routineTotal,
} from '../../lib/multiattack';
import {
  actionCostGlyph,
  actionCostLabel,
  resolveActionCost,
  type ActionCost,
} from '../../lib/pf2e-actions';
import type { Entry } from '../../types';

/**
 * Compact buttons for combatant activities — optional PF2e cost glyphs,
 * damage line, and click-to-use.
 */
export function ActionStrip({
  actions,
  actionCosts,
  actionsRemaining,
  showCosts,
  disabled,
  onUse,
}: {
  actions: Entry[];
  actionCosts?: Record<string, ActionCost>;
  actionsRemaining?: number;
  showCosts?: boolean;
  disabled?: boolean;
  onUse: (entry: Entry, cost: ActionCost) => void;
}) {
  if (actions.length === 0) return null;
  const remaining = actionsRemaining ?? 3;

  return (
    <div
      className="flex flex-wrap items-center gap-1.5"
      onClick={(e) => e.stopPropagation()}
      role="group"
      aria-label="Activities"
    >
      {actions.map((a) => {
        const cost = showCosts ? resolveActionCost(actionCosts, a.name) : 1;
        const spend =
          !showCosts || cost === 'reaction' || cost === 'free'
            ? 0
            : (cost as 1 | 2 | 3);
        const tooExpensive = showCosts && spend > 0 && remaining < spend;
        const dmg = formatEntryDamageLine(a);
        const offense = formatEntryOffense(a);
        const req = a.requirements?.trim();
        const time = a.duration?.trim();
        // Multiattack carries no bonus or damage of its own, so the chip read
        // as one that did nothing. The ×N says a click writes a whole routine.
        const routine = multiattackRoutine(a, actions);
        return (
          <button
            key={a.name}
            type="button"
            className={`inline-flex max-w-[18rem] items-center gap-1.5 truncate rounded-md border px-2 py-1 font-mono-stats text-[11px] transition-colors ${
              tooExpensive
                ? 'border-border/60 bg-surface text-muted line-through opacity-55'
                : 'border-border bg-panel-2/90 text-text hover:border-accent/55 hover:bg-accent/10'
            }`}
            disabled={disabled || tooExpensive}
            title={`${a.name}${offense ? ` — ${offense}` : ''}${dmg ? ` — ${dmg}` : ''}${
              time ? `\nTime: ${time}` : ''
            }${req ? `\nRequirements: ${req}` : ''} — ${
              showCosts ? actionCostLabel(cost) : 'Roll'
            }\n${
              a.attackBonus != null
                ? `Click: roll ${offense}${dmg ? ` & ${dmg}` : ''} (with crit detection & quick apply)`
                : routine
                  ? `Click: roll ${formatRoutine(routine)} routine`
                  : dmg
                    ? `Click: roll ${dmg} damage`
                    : 'Click: log the action'
            }${a.desc ? `\n\n${a.desc}` : ''}`}
            onClick={() => onUse(a, cost)}
          >
            {showCosts && (
              <span className="text-accent" aria-hidden>
                {actionCostGlyph(cost)}
              </span>
            )}
            <span className="font-sans text-[11px] font-semibold text-text">
              {a.name}
            </span>
            {routine && (
              <span
                className="text-[10px] font-semibold tabular-nums text-accent"
                aria-label={`Runs ${formatRoutine(routine)}`}
              >
                ×{routineTotal(routine)}
              </span>
            )}
            {offense && (
              <span className="text-[10px] tabular-nums text-accent">
                {offense}
              </span>
            )}
            {time && (
              <span className="text-[10px] text-amber" aria-label={`Time: ${time}`}>
                {time}
              </span>
            )}
            {req && (
              <span className="text-[10px] text-amber" aria-label="Has requirements">
                req
              </span>
            )}
            {dmg && (
              <span className="text-[10px] font-medium text-damage">{dmg}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** @deprecated Use ActionStrip — kept as an alias for older imports. */
export { ActionStrip as Pf2eActionStrip };
