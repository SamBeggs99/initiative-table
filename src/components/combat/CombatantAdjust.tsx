import { withMaxHp } from '../../lib/combat';
import { formatModifier } from '../../lib/statblock-derived';
import { saveRows, setSave } from '../../lib/statblock-saves';
import type { Combatant, StatBlock, System } from '../../types';
import { NullableNumberField, NumberField } from '../ui/NumberField';

/**
 * The numbers a DM needs to correct once the creature is already on the board.
 *
 * Nothing here touches the bestiary. A combatant's stat block is a deep clone
 * taken at add time — deliberately frozen against sync — so editing it is a
 * note about this one creature in this one fight, which is exactly what a
 * rolled hit point total or a one-off save proficiency is.
 */
export function CombatantAdjust({
  combatant,
  system,
  onPatch,
}: {
  combatant: Combatant;
  system: System;
  onPatch: (patch: Partial<Combatant>) => void;
}) {
  const block = combatant.statBlock;

  const patchBlock = (next: StatBlock) => onPatch({ statBlock: next });

  return (
    <div className="space-y-3 text-sm">
      <section className="space-y-1.5">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted">
          Hit points
        </h3>
        <div className="grid grid-cols-3 gap-2">
          <label className="block text-xs text-muted">
            Current
            <NumberField
              min={0}
              max={combatant.maxHp}
              className="field mt-0.5 w-full py-1 font-mono-stats tabular-nums"
              value={combatant.hp}
              onChange={(hp) => onPatch({ hp })}
            />
          </label>
          <label className="block text-xs text-muted">
            Max
            <NumberField
              min={1}
              className="field mt-0.5 w-full py-1 font-mono-stats tabular-nums"
              value={combatant.maxHp}
              // The ceiling moves as they type; the current total is only
              // brought down once the number has settled, or retyping 42 as 50
              // would strand the creature on the 5 it passed through.
              onChange={(maxHp) => onPatch({ maxHp })}
              onCommit={(maxHp) => onPatch(withMaxHp(combatant, maxHp))}
            />
          </label>
          <label className="block text-xs text-muted">
            Temp
            <NumberField
              min={0}
              allowEmpty
              className="field mt-0.5 w-full py-1 font-mono-stats tabular-nums"
              value={combatant.tempHp}
              onChange={(tempHp) => onPatch({ tempHp })}
            />
          </label>
        </div>
        <p className="text-[11px] leading-snug text-muted">
          Raising the max does not heal — nudge Current too if the creature
          should have the extra hit points in hand.
        </p>
      </section>

      <section className="space-y-1.5">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted">
          Armour class &amp; initiative
        </h3>
        <div className="grid grid-cols-3 gap-2">
          <label className="block text-xs text-muted">
            AC
            <NumberField
              min={0}
              className="field mt-0.5 w-full py-1 font-mono-stats tabular-nums"
              value={combatant.ac}
              onChange={(ac) => onPatch({ ac })}
            />
          </label>
          <label className="block text-xs text-muted">
            Init bonus
            <NumberField
              min={-10}
              max={20}
              allowEmpty
              className="field mt-0.5 w-full py-1 font-mono-stats tabular-nums"
              value={combatant.initiativeBonus ?? 0}
              onChange={(n) =>
                onPatch({ initiativeBonus: n === 0 ? undefined : n })
              }
              aria-label="Initiative bonus on top of the Dex modifier"
            />
          </label>
          <label className="block text-xs text-muted">
            Initiative
            <NullableNumberField
              className="field mt-0.5 w-full py-1 font-mono-stats tabular-nums"
              placeholder="—"
              value={combatant.initiative}
              onChange={(initiative) => onPatch({ initiative })}
            />
          </label>
        </div>
        <p className="text-[11px] leading-snug text-muted">
          The bonus applies to the next roll. Initiative is the number on the
          board right now — change it to move the creature in the order.
        </p>
      </section>

      {system === 'dnd5e' && (
        <section className="space-y-1.5">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-muted">
            Legendary resistance
          </h3>
          <div className="grid grid-cols-3 gap-2">
            <label className="block text-xs text-muted">
              Per day
              <NumberField
                min={0}
                max={10}
                className="field mt-0.5 w-full py-1 font-mono-stats tabular-nums"
                value={combatant.legendaryResistance.max}
                onChange={(max) =>
                  onPatch({
                    legendaryResistance: {
                      ...combatant.legendaryResistance,
                      max,
                    },
                  })
                }
                onCommit={(max) =>
                  onPatch({
                    legendaryResistance: {
                      max,
                      used: Math.min(combatant.legendaryResistance.used, max),
                    },
                  })
                }
              />
            </label>
            <label className="block text-xs text-muted">
              Used
              <NumberField
                min={0}
                max={combatant.legendaryResistance.max}
                className="field mt-0.5 w-full py-1 font-mono-stats tabular-nums"
                value={combatant.legendaryResistance.used}
                onChange={(used) =>
                  onPatch({
                    legendaryResistance: {
                      ...combatant.legendaryResistance,
                      used,
                    },
                  })
                }
              />
            </label>
          </div>
          <p className="text-[11px] leading-snug text-muted">
            Set Per day above zero to give a creature the pip when its trait is
            worded in a way the sheet could not read.
          </p>
        </section>
      )}

      {system === 'dnd5e' && combatant.legendaryActions.max > 0 && (
        <section className="space-y-1.5">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-muted">
            Legendary actions
          </h3>
          <div className="grid grid-cols-3 gap-2">
            <label className="block text-xs text-muted">
              Per round
              <NumberField
                min={0}
                max={10}
                className="field mt-0.5 w-full py-1 font-mono-stats tabular-nums"
                value={combatant.legendaryActions.max}
                onChange={(max) =>
                  onPatch({
                    legendaryActions: { ...combatant.legendaryActions, max },
                  })
                }
                onCommit={(max) =>
                  onPatch({
                    legendaryActions: {
                      max,
                      // Spending four and then being told the cap is three
                      // must not leave a negative pool behind.
                      used: Math.min(combatant.legendaryActions.used, max),
                    },
                  })
                }
              />
            </label>
            <label className="block text-xs text-muted">
              Used
              <NumberField
                min={0}
                max={combatant.legendaryActions.max}
                className="field mt-0.5 w-full py-1 font-mono-stats tabular-nums"
                value={combatant.legendaryActions.used}
                onChange={(used) =>
                  onPatch({
                    legendaryActions: { ...combatant.legendaryActions, used },
                  })
                }
              />
            </label>
          </div>
          <p className="text-[11px] leading-snug text-muted">
            Spent between turns and refilled at the start of this creature's
            own turn. The LA pip on the row spends them one at a time.
          </p>
        </section>
      )}

      {block ? (
        <section className="space-y-1.5">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-muted">
            Saving throws
          </h3>
          <div
            className={`grid gap-1 ${
              system === 'pf2e' ? 'grid-cols-3' : 'grid-cols-3 sm:grid-cols-6'
            }`}
          >
            {saveRows(block, system).map((row) => (
              <div key={row.ability} className="text-center text-xs text-muted">
                <label htmlFor={`adjust-save-${row.ability}`}>{row.label}</label>
                <NullableNumberField
                  id={`adjust-save-${row.ability}`}
                  min={-20}
                  max={40}
                  className="field mt-0.5 w-full px-1 py-1 text-center font-mono-stats tabular-nums"
                  placeholder={formatModifier(row.derived)}
                  value={row.value}
                  onChange={(next) =>
                    patchBlock(setSave(block, row.ability, next))
                  }
                  aria-label={`${row.label} save`}
                />
              </div>
            ))}
          </div>
          <p className="text-[11px] leading-snug text-muted">
            The number the sheet prints, not a bonus on top of it. Empty rolls
            the ability modifier — the faint number is what that would be.
          </p>
        </section>
      ) : (
        <p className="text-[11px] leading-snug text-muted">
          No stat block on this combatant, so its saves roll straight off the
          ability modifiers and there is nothing here to override.
        </p>
      )}
    </div>
  );
}
