import { useState } from 'react';
import { Check, ChevronDown, ChevronRight, Coins } from 'lucide-react';
import { lootKindLabel, pendingLoot } from '../../lib/loot';
import { selectActiveCombat, useStore } from '../../store';

/** Live-fight loot bar — compact by default so combat stays front-and-center. */
export function CombatLootPanel({ sharedScreen }: { sharedScreen?: boolean }) {
  const combat = useStore(selectActiveCombat);
  const awardLoot = useStore((s) => s.awardLoot);
  const awardAllLoot = useStore((s) => s.awardAllLoot);
  const clearAwardedLoot = useStore((s) => s.clearAwardedLoot);
  const [expanded, setExpanded] = useState(false);

  const loot = combat.loot ?? [];
  if (sharedScreen || loot.length === 0) return null;

  const pending = pendingLoot(loot);
  const awardedCount = loot.filter((l) => l.awarded && l.text.trim()).length;
  const ordered = [...loot].sort((a, b) => {
    if (!!b.boss !== !!a.boss) return a.boss ? -1 : 1;
    if (!!a.awarded !== !!b.awarded) return a.awarded ? 1 : -1;
    return 0;
  });

  return (
    <section className="shrink-0 border-b border-border bg-panel/50 px-3 py-1.5 sm:px-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          className="group flex min-w-0 items-center gap-2 text-left text-xs transition-colors hover:text-text"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
        >
          <span className="text-muted transition-colors group-hover:text-accent">
            {expanded ? (
              <ChevronDown size={14} aria-hidden />
            ) : (
              <ChevronRight size={14} aria-hidden />
            )}
          </span>
          <Coins size={13} className="shrink-0 text-accent" aria-hidden />
          <span className="font-semibold text-text">Loot</span>
          <span className="truncate text-muted">
            ·{' '}
            {pending.length > 0
              ? `${pending.length} pending`
              : `${awardedCount} awarded`}
            {combat.sourceEncounterName ? ` · ${combat.sourceEncounterName}` : ''}
          </span>
        </button>

        <div className="flex shrink-0 items-center gap-1.5">
          {awardedCount > 0 && (
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              title="Already in Notes — remove from this canvas"
              onClick={() => clearAwardedLoot()}
            >
              Clear awarded
            </button>
          )}
          {pending.length > 0 && (
            <button
              type="button"
              className="btn btn-sm btn-accent"
              onClick={() => awardAllLoot()}
            >
              Award all ({pending.length})
            </button>
          )}
        </div>
      </div>

      {expanded && (
        <ul className="panel-enter mt-2 space-y-1.5 pb-1 text-xs">
          {ordered.map((line) => (
            <li
              key={line.id}
              className={`flex items-center gap-2.5 rounded-md border px-2.5 py-1.5 transition-colors ${
                line.awarded
                  ? 'border-border/50 bg-surface/40 text-muted line-through'
                  : line.boss
                    ? 'border-accent/40 bg-accent/8 text-text'
                    : 'border-border/80 bg-panel-2/50 text-text'
              }`}
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-[11px] text-muted">
                  {line.boss && (
                    <span className="font-semibold text-accent">Boss</span>
                  )}
                  {line.boss && <span aria-hidden>·</span>}
                  <span>{lootKindLabel(line.kind)}</span>
                </div>
                <div className="font-medium leading-snug">{line.text}</div>
              </div>
              {!line.awarded ? (
                <button
                  type="button"
                  className="btn btn-sm btn-ghost shrink-0"
                  onClick={() => awardLoot(line.id)}
                >
                  Award
                </button>
              ) : (
                <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-heal">
                  <Check size={12} aria-hidden />
                  Awarded
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
