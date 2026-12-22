import { useMemo, useState } from 'react';
import {
  damageAfterSave,
  flatTraitAmount,
  resistanceTier,
  rollAbilitySave,
} from '../../lib/combat';
import { PF2E_SAVE_ABILITY, type Pf2eSaveKey } from '../../lib/statblock-saves';
import { selectActiveCampaign, useStore } from '../../store';
import type { Ability, Combatant } from '../../types';
import { NumberField } from '../ui/NumberField';
import { useDialog } from '../ui/useDialog';

/**
 * One combatant's die roll. Only the dice are frozen here: whether it beat the
 * DC and how the damage type lands are derived from the current inputs, so
 * fixing a wrong DC or type after rolling updates the preview.
 */
interface SaveRoll {
  combatant: Combatant;
  roll: number;
  total: number;
}

const ABILITIES: Ability[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];

/**
 * Pathfinder files its three saves under con / dex / wis, so the picker is the
 * same six entries either way — but a PF2e DM is looking for "Reflex", not
 * "DEX", and the three abilities that are not saves have no business being
 * offered on a PF2e sheet.
 */
const PF2E_LABELS: Record<Pf2eSaveKey, string> = {
  fortitude: 'Fortitude',
  reflex: 'Reflex',
  will: 'Will',
};

function saveOptions(pf2e: boolean): { ability: Ability; label: string }[] {
  if (!pf2e) {
    return ABILITIES.map((a) => ({ ability: a, label: a.toUpperCase() }));
  }
  return (Object.keys(PF2E_SAVE_ABILITY) as Pf2eSaveKey[]).map((key) => ({
    ability: PF2E_SAVE_ABILITY[key],
    label: PF2E_LABELS[key],
  }));
}

export function BulkSaveDialog({
  combatants,
  onApply,
  onClose,
}: {
  combatants: Combatant[];
  onApply: (results: { combatantId: string; damage: number }[]) => void;
  onClose: () => void;
}) {
  const dialog = useDialog({ onClose });
  const campaign = useStore(selectActiveCampaign);
  const options = saveOptions(campaign?.system === 'pf2e');
  const [dc, setDc] = useState(15);
  const [ability, setAbility] = useState<Ability>('dex');
  const [damage, setDamage] = useState(0);
  const [damageType, setDamageType] = useState('');
  const [halfOnSuccess, setHalfOnSuccess] = useState(true);
  const [rows, setRows] = useState<SaveRoll[] | null>(null);
  const usesFlatTraits = campaign?.system === 'pf2e';

  const rollAll = () => {
    setRows(
      combatants.map((c) => ({ combatant: c, ...rollAbilitySave(c, ability) })),
    );
  };

  const preview = useMemo(() => {
    if (!rows) return [];
    return rows.map(({ combatant, roll, total }) => {
      const success = total >= dc;
      const tier = resistanceTier(combatant, damageType);
      const flatAmount = usesFlatTraits
        ? flatTraitAmount(combatant, damageType, tier)
        : null;
      return {
        combatantId: combatant.id,
        name: combatant.name,
        roll,
        total,
        success,
        tier,
        applied: damageAfterSave({
          baseDamage: damage,
          saved: success,
          halfOnSuccess,
          tier,
          flatAmount,
        }),
      };
    });
  }, [rows, dc, damageType, damage, halfOnSuccess, usesFlatTraits]);

  return (
    <div {...dialog}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bulk-save-title"
    >
      <div className="max-h-[90vh] w-full max-w-lg overflow-auto card shadow-2xl">
        <div className="flex items-center justify-between border-b border-border px-3 py-2">
          <h2 id="bulk-save-title" className="text-sm font-semibold text-text">
            Bulk save ({combatants.length})
          </h2>
          <button
            type="button"
            className="text-sm text-muted"
            onClick={onClose}
          >
            Esc
          </button>
        </div>

        <div className="space-y-3 p-3 text-sm">
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs text-muted">
              DC
              <NumberField
                className="mt-0.5 w-full rounded border border-border bg-panel-2 px-2 py-1 font-mono-stats tabular-nums text-text"
                value={dc}
                onChange={(n) => setDc(n)}
              />
            </label>
            <label className="text-xs text-muted">
              Ability
              <select
                className="mt-0.5 w-full rounded border border-border bg-panel-2 px-2 py-1 text-text"
                value={ability}
                onChange={(e) => setAbility(e.target.value as Ability)}
              >
                {options.map((o) => (
                  <option key={o.ability} value={o.ability}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs text-muted">
              Damage
              <NumberField
                className="mt-0.5 w-full rounded border border-border bg-panel-2 px-2 py-1 font-mono-stats tabular-nums text-text"
                value={damage}
                onChange={(n) => setDamage(n)}
              />
            </label>
            <label className="text-xs text-muted">
              Type (for resistance)
              <input
                className="mt-0.5 w-full rounded border border-border bg-panel-2 px-2 py-1 text-text"
                value={damageType}
                onChange={(e) => setDamageType(e.target.value)}
                placeholder="fire"
              />
            </label>
          </div>

          <label className="flex items-center gap-2 text-xs text-muted">
            <input
              type="checkbox"
              checked={halfOnSuccess}
              onChange={(e) => setHalfOnSuccess(e.target.checked)}
            />
            Half damage on success (full on fail)
          </label>

          <button
            type="button"
            className="btn btn-accent"
            onClick={rollAll}
          >
            Roll all saves
          </button>

          {preview.length > 0 && (
            <ul className="space-y-1 font-mono-stats text-xs tabular-nums">
              {preview.map((r) => (
                <li key={r.combatantId} className="flex justify-between gap-2">
                  <span className="truncate text-text">{r.name}</span>
                  <span className={r.success ? 'text-heal' : 'text-damage'}>
                    {r.roll}→{r.total} {r.success ? 'OK' : 'FAIL'}
                    {r.tier !== 'normal' ? ` [${r.tier}]` : ''} → {r.applied} dmg
                  </span>
                </li>
              ))}
            </ul>
          )}

          <div className="flex gap-2">
            <button
              type="button"
              disabled={!preview.length || damage <= 0}
              className="rounded border border-damage px-2 py-1 text-xs text-damage disabled:opacity-40"
              onClick={() => {
                onApply(
                  preview.map((r) => ({
                    combatantId: r.combatantId,
                    damage: r.applied,
                  })),
                );
                onClose();
              }}
            >
              Apply damage
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              onClick={onClose}
            >
              Cancel
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
