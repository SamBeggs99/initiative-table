import { useState } from 'react';
import { rollExpression } from '../../lib/dice';
import { nextActiveIndex } from '../../lib/turn';
import { selectActiveCombat, useStore } from '../../store';

const DICE = [4, 6, 8, 10, 12, 20] as const;

/** The latest log line, quick dice, and who is up next. */
export function CockpitFooter({ onOpenLog }: { onOpenLog: () => void }) {
  const latest = useStore((s) => s.log[s.log.length - 1]);
  const combat = useStore(selectActiveCombat);
  const nextTurn = useStore((s) => s.nextTurn);
  const pushLog = useStore((s) => s.pushLog);
  const [lastRoll, setLastRoll] = useState<string | null>(null);

  const roll = (sides: number) => {
    const { total } = rollExpression(`1d${sides}`);
    setLastRoll(`d${sides} = ${total}`);
    pushLog(`Quick roll: d${sides} → ${total}`, 'info');
  };

  // The same walk Next takes, so this never names a corpse it would skip.
  const upNext = combat.started
    ? combat.combatants[nextActiveIndex(combat.combatants, combat.turnIndex).index]
    : undefined;

  return (
    <footer className="ck-footer">
      <button
        type="button"
        className="ck-footer-log"
        onClick={onOpenLog}
        title={latest ? `${latest.message}\n\nOpen the session log` : 'Open the session log'}
      >
        {/* Lives here because the full log is unmounted whenever its tab is not open. */}
        <span role="log" aria-live="polite">
          {latest?.message ?? 'No events yet'}
        </span>
      </button>
      <div className="ck-dice" role="group" aria-label="Quick dice">
        {DICE.map((d) => (
          <button
            key={d}
            type="button"
            className="ck-die"
            title={`Roll a d${d}`}
            onClick={() => roll(d)}
          >
            d{d}
          </button>
        ))}
        <span className="ck-last-roll">{lastRoll ?? ''}</span>
      </div>
      <div className="flex min-w-0 justify-end">
        {upNext && (
          <button
            type="button"
            className="btn btn-primary min-w-0"
            onClick={nextTurn}
            title={`End this turn. ${upNext.name} is up next.`}
          >
            <span className="truncate">Next: {upNext.name}</span>
            <span aria-hidden>→</span>
          </button>
        )}
      </div>
    </footer>
  );
}
