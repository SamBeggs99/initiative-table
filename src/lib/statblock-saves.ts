import { abilityModifier, abilityBonusOf, ABILITY_LABELS } from './statblock-derived';
import type { Ability, StatBlock, System } from '../types';

/**
 * Pathfinder prints three saves; the store keeps six.
 *
 * `normalize-nethys` already files Fortitude / Reflex / Will under con / dex /
 * wis, so `StatBlock.saves` is the one ability-keyed store for both systems and
 * nothing downstream has to branch. What differs is only what the DM reads:
 * a PF2e sheet never says "Constitution save". These rows carry the label, and
 * `setSave` keeps the `pf2e` block's own copy of the number in step.
 */
export const PF2E_SAVE_ABILITY = {
  fortitude: 'con',
  reflex: 'dex',
  will: 'wis',
} as const satisfies Record<string, Ability>;

export type Pf2eSaveKey = keyof typeof PF2E_SAVE_ABILITY;

export interface SaveRow {
  ability: Ability;
  label: string;
  /** The printed save, or null when the sheet prints none. */
  value: number | null;
  /** What the roll uses when `value` is null. */
  derived: number;
}

const FIVE_E: Ability[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
const PF2E_LABELS: Record<Pf2eSaveKey, string> = {
  fortitude: 'Fort',
  reflex: 'Ref',
  will: 'Will',
};

/** The ability modifier a save falls back to, manual overlay included. */
export function derivedSaveMod(block: StatBlock, ability: Ability): number {
  return (
    abilityModifier(block.abilities[ability]) +
    abilityBonusOf(block.abilityBonuses, ability)
  );
}

/** The save boxes this system's sheet actually prints, in sheet order. */
export function saveRows(block: StatBlock, system: System): SaveRow[] {
  const row = (ability: Ability, label: string): SaveRow => ({
    ability,
    label,
    value: block.saves[ability] ?? null,
    derived: derivedSaveMod(block, ability),
  });
  if (system === 'pf2e') {
    return (Object.keys(PF2E_SAVE_ABILITY) as Pf2eSaveKey[]).map((key) =>
      row(PF2E_SAVE_ABILITY[key], PF2E_LABELS[key]),
    );
  }
  return FIVE_E.map((ab) => row(ab, ABILITY_LABELS[ab]));
}

/**
 * Set one printed save, or clear it with `null` so the roll derives it again.
 *
 * Returns a new block — the PF2e trio is written through as well, because the
 * sheet renders Fortitude from `pf2e.fortitude` and would otherwise keep
 * printing the old number next to a roll using the new one.
 */
export function setSave(
  block: StatBlock,
  ability: Ability,
  value: number | null,
): StatBlock {
  const saves = { ...block.saves };
  if (value == null) delete saves[ability];
  else saves[ability] = value;

  const next: StatBlock = { ...block, saves };
  if (!block.pf2e) return next;

  const key = (Object.keys(PF2E_SAVE_ABILITY) as Pf2eSaveKey[]).find(
    (k) => PF2E_SAVE_ABILITY[k] === ability,
  );
  if (!key) return next;
  next.pf2e = {
    ...block.pf2e,
    [key]: value ?? derivedSaveMod(block, ability),
  };
  return next;
}
