import { addDice } from './dice';
import { spellDamageOf } from './creature-spells';
import type { Spell } from '../types';

/**
 * A spell that scales by a flat lot of dice per level, read off its own prose.
 *
 * `dice` lands once per `perLevels` levels above `baseLevel`. Most 5e spells
 * are one lot per level; a handful (Spiritual Weapon) go one lot per two.
 */
export interface UpcastRule {
  dice: string;
  baseLevel: number;
  perLevels: number;
}

export interface UpcastAt {
  level: number;
  /** How many lots of the rule's dice this level has earned. */
  steps: number;
  /** The scaled increment on its own — `2d6` — or null below the base level. */
  added: string | null;
  /** Printed damage plus the increment, when the spell prints damage at all. */
  total: string | null;
  /** Damage type carried through from the printed line, for the label. */
  type?: string;
}

/** 5e stops at 9th-level slots; a PF2e spell ranks up to 10. */
export function maxCastLevel(spell: Pick<Spell, 'system'>): number {
  return spell.system === 'pf2e' ? 10 : 9;
}

const ORDINAL_SUFFIX = '(?:st|nd|rd|th)';

/**
 * "…increases by 1d6 for each slot level above 3rd."
 *
 * The dice and the cadence can be a few words apart ("the initial damage
 * increases by 1d6 for each…"), so the gap is lazy but capped, and stops at a
 * sentence end: two unrelated sentences must not be stitched into one rule.
 */
const FIVE_E = new RegExp(
  String.raw`(\d+d\d+)[^.]{0,40}?for\s+(each|every\s+(?:two|2|other))\s+slot\s+levels?\s+above\s+(\d+)` +
    ORDINAL_SUFFIX,
  'i',
);

/** PF2e: "Heightened (+1) The damage increases by 2d6." */
const PF2E = /heightened\s*\(\s*\+\s*(\d+)\s*\)[^\n]*?(\d+d\d+)/i;

/**
 * The scaling rule a spell states, or null when it states none we can compute.
 *
 * Deliberately narrow. "One more dart for each slot level above 1st" and "an
 * additional 5 hit points" are real scaling and not dice, so they come back
 * null and the prose stands on its own — a wrong number on a spell sheet is
 * worse than no number.
 */
export function parseUpcastRule(
  spell: Pick<Spell, 'level' | 'system' | 'higherLevel' | 'pf2e'>,
): UpcastRule | null {
  // A cantrip's "At Higher Levels" is a character-level table (5th/11th/17th),
  // not slot upcasting. Different rule, and not one this reads.
  if (spell.level < 1) return null;

  const five = spell.higherLevel?.match(FIVE_E);
  if (five) {
    const cadence = five[2]!.toLowerCase();
    return {
      dice: five[1]!,
      baseLevel: Number(five[3]),
      perLevels: cadence.startsWith('each') ? 1 : 2,
    };
  }

  const heighten = spell.pf2e?.heighten ?? spell.higherLevel;
  const pf = heighten?.match(PF2E);
  if (pf) {
    return {
      dice: pf[2]!,
      baseLevel: spell.level,
      perLevels: Math.max(1, Number(pf[1])),
    };
  }

  return null;
}

/**
 * What the spell deals when cast at `level`.
 *
 * Casting at or below its own level earns no increment, and a level below it
 * never subtracts dice — a slot you do not have is not a weaker spell.
 */
export function upcastAt(
  spell: Pick<Spell, 'level' | 'system' | 'desc' | 'higherLevel' | 'pf2e'>,
  level: number,
): UpcastAt | null {
  const rule = parseUpcastRule(spell);
  if (!rule) return null;

  const steps = Math.max(
    0,
    Math.floor((level - rule.baseLevel) / rule.perLevels),
  );
  const base = spellDamageOf(spell);

  return {
    level,
    steps,
    added: steps > 0 ? addDice('0', rule.dice, steps) : null,
    total: base ? addDice(base.expr, rule.dice, steps) : null,
    type: base?.type,
  };
}

/** The cast levels worth offering: the spell's own, up to the system's ceiling. */
export function castLevels(spell: Pick<Spell, 'level' | 'system'>): number[] {
  const top = maxCastLevel(spell);
  const out: number[] = [];
  for (let l = Math.max(1, spell.level); l <= top; l++) out.push(l);
  return out;
}
