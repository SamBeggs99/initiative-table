import type { Combatant } from '../../types';
import type { StatBlockFormModel } from '../../systems';

export function ResourcePips({
  combatant,
  form,
  active,
  combatStarted,
  onToggleReaction,
  onToggleConcentration,
  onSpendLegendary,
  onSpendResistance,
  onRestoreResistance,
  onRestoreLegendary,
  onSpendLimited,
  onRestoreLimited,
  onSpendAction,
  onRestoreActions,
}: {
  combatant: Combatant;
  form: StatBlockFormModel;
  /** This creature is the one whose turn it is. */
  active: boolean;
  /** Initiative is running. Nothing is spendable before that. */
  combatStarted: boolean;
  onToggleReaction: () => void;
  onToggleConcentration: () => void;
  onSpendLegendary: () => void;
  onSpendResistance: () => void;
  onRestoreResistance: () => void;
  /** Take back one legendary action — a misclick should never cost the round. */
  onRestoreLegendary: () => void;
  onSpendLimited: (name: string) => void;
  onRestoreLimited: (name: string) => void;
  /** Spend one action from the PF2e turn pool. */
  onSpendAction?: () => void;
  /** Reset to 3 actions (and clear MAP). */
  onRestoreActions?: () => void;
}) {
  const hasLegendary = form.showLegendaryBlock && combatant.legendaryActions.max > 0;
  const hasResistance =
    form.showLegendaryResistance && combatant.legendaryResistance.max > 0;
  const hasLimited = combatant.limitedUses.some((u) => u.max > 0);
  const actionsLeft = combatant.actionsRemaining ?? 3;
  const spent = Math.max(0, Math.min(3, 3 - actionsLeft));

  // A corpse's unspent resources are not a reminder, they are a distraction.
  const standing = combatStarted && combatant.hp > 0;
  const legendaryLeft =
    combatant.legendaryActions.max - combatant.legendaryActions.used;
  const resistanceLeft =
    combatant.legendaryResistance.max - combatant.legendaryResistance.used;

  /*
   * Legendary actions are spent at the end of somebody *else's* turn and they
   * refill at the start of this creature's own, so the window where the pip
   * has anything to say is exactly the window where the DM is reading another
   * row. On its own turn the pool has just reset and spending one is not even
   * legal — glowing then would teach the wrong rule.
   */
  const legendaryLive = hasLegendary && standing && !active && legendaryLeft > 0;

  /*
   * The resistance gets the gold but not the shimmer. Its charges are per day,
   * not per round, and the right play most of the time is to keep them — a pip
   * that nags every turn is nagging towards a bad decision. Steady is enough:
   * the eye finds it on the round it matters, and finding it was the problem.
   */
  const resistanceLit = hasResistance && standing && resistanceLeft > 0;

  return (
    <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
      <button
        type="button"
        className={`pip ${combatant.reactionUsed ? 'pip-spent' : 'row-affordance'}`}
        onClick={onToggleReaction}
        title={combatant.reactionUsed ? 'Reaction used — click to restore' : 'Spend reaction'}
      >
        Rxn
      </button>

      <button
        type="button"
        className={`pip ${combatant.concentrating ? 'pip-on' : 'row-affordance'}`}
        onClick={onToggleConcentration}
        title="Concentration"
      >
        Conc
      </button>

      {hasLegendary && (
        <button
          type="button"
          className={`pip font-mono-stats tabular-nums ${
            legendaryLive ? 'pip-legendary pip-legendary-live' : ''
          }`}
          onClick={onSpendLegendary}
          title={
            legendaryLive
              ? `${legendaryLeft} legendary action${
                  legendaryLeft === 1 ? '' : 's'
                } unspent this round — click to spend one`
              : 'Spend legendary action'
          }
        >
          LA {combatant.legendaryActions.used}/{combatant.legendaryActions.max}
        </button>
      )}
      {hasLegendary && combatant.legendaryActions.used > 0 && (
        <button
          type="button"
          className="pip"
          onClick={onRestoreLegendary}
          title="Give one legendary action back"
          aria-label="Give one legendary action back"
        >
          ↺
        </button>
      )}

      {hasResistance && (
        <>
          {/*
            A readout until now, which made the whole point moot: being
            reminded of a resource you cannot spend from where you are looking
            is worse than not being reminded. Click spends one, the same
            bargain the legendary-action pip has always made.
          */}
          <button
            type="button"
            className={`pip font-mono-stats tabular-nums ${
              resistanceLit ? 'pip-legendary' : ''
            }`}
            onClick={onSpendResistance}
            title={
              resistanceLeft > 0
                ? `${resistanceLeft} legendary resistance${
                    resistanceLeft === 1 ? '' : 's'
                  } left — click to turn a failed save into a success`
                : 'No legendary resistance left'
            }
          >
            LR {combatant.legendaryResistance.used}/
            {combatant.legendaryResistance.max}
          </button>
          {/*
            Per day, not per round: nothing gives one of these back until a
            long rest, so a stray tap would otherwise cost a resource for the
            rest of the session with the Adjust dialog as the only way back.
            Shown only once there is a spend to take back.
          */}
          {combatant.legendaryResistance.used > 0 && (
            <button
              type="button"
              className="pip"
              onClick={onRestoreResistance}
              title="Give one legendary resistance back"
              aria-label="Give one legendary resistance back"
            >
              ↺
            </button>
          )}
        </>
      )}

      {form.showPf2eBlock && (
        <>
          <button
            type="button"
            className="pip font-mono-stats tabular-nums"
            title="Click: spend 1 action"
            onClick={onSpendAction}
          >
            {/*
              Three slots, filled for what is left and hollow for what is spent,
              rather than a glyph for the count. At a glance it reads as a turn
              partly used; the old version printed the free-action mark at zero,
              which said the opposite of what it meant.
            */}
            <span className="text-accent" aria-hidden>
              {'◆'.repeat(3 - spent)}
            </span>
            <span className="text-muted/60" aria-hidden>
              {'◇'.repeat(spent)}
            </span>{' '}
            {actionsLeft} MAP {combatant.mapPenalty ?? 0}
          </button>
          {/*
            A visible way back. Spending was one click and restoring was a
            shift-click documented only in a tooltip, so an extra tap on the pip
            was unrecoverable in practice. Shown only once there is something to
            undo, so a fresh turn stays uncluttered.
          */}
          {(spent > 0 || (combatant.mapPenalty ?? 0) > 0) && (
            <button
              type="button"
              className="pip"
              onClick={onRestoreActions}
              title="Restore all 3 actions and clear MAP"
              aria-label="Restore actions"
            >
              ↺
            </button>
          )}
        </>
      )}

      {hasLimited &&
        combatant.limitedUses
          .filter((u) => u.max > 0)
          .map((u) => (
            <span key={u.name} className="inline-flex items-center gap-1">
              <button
                type="button"
                className="pip font-mono-stats tabular-nums"
                onClick={() => onSpendLimited(u.name)}
                title={u.recharge ? `Recharge ${u.recharge}` : u.name}
              >
                {u.name} {u.used}/{u.max}
              </button>
              {u.used > 0 && (
                <button
                  type="button"
                  className="pip"
                  onClick={() => onRestoreLimited(u.name)}
                  title={`Give one ${u.name} back`}
                  aria-label={`Give one ${u.name} back`}
                >
                  ↺
                </button>
              )}
            </span>
          ))}
    </div>
  );
}
