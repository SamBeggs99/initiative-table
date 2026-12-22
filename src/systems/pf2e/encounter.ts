import type { BudgetMonster, BudgetPartyMember, Difficulty } from '../types';

/** Base XP budgets for a party of 4 (GM Core). */
const BASE_BUDGET_4 = {
  trivial: 40,
  low: 60,
  moderate: 80,
  severe: 120,
  extreme: 160,
} as const;

/** Per-character adjustment away from party size 4. */
const PER_PC = {
  trivial: 10,
  low: 15,
  moderate: 20,
  severe: 30,
  extreme: 40,
} as const;

/**
 * XP for one creature by its level minus the party's (GM Core). Anything at
 * -4 or below is worth the floor; anything at +4 or above the ceiling.
 */
const CREATURE_XP_BY_LEVEL_DIFF: Record<number, number> = {
  [-4]: 10,
  [-3]: 15,
  [-2]: 20,
  [-1]: 30,
  0: 40,
  1: 60,
  2: 80,
  3: 120,
  4: 160,
};
const LEVEL_DIFF_MIN = -4;
const LEVEL_DIFF_MAX = 4;

/**
 * XP awarded for a creature relative to the party's level. The table is for
 * whole levels, so a fractional difference (a mixed-level party's mean) is
 * rounded rather than falling through to the +4 ceiling.
 */
export function creatureXpForLevelDiff(creatureLevel: number, partyLevel: number): number {
  const diff = Math.round(creatureLevel - partyLevel);
  if (!Number.isFinite(diff)) return CREATURE_XP_BY_LEVEL_DIFF[0]!;
  const clamped = Math.min(LEVEL_DIFF_MAX, Math.max(LEVEL_DIFF_MIN, diff));
  return CREATURE_XP_BY_LEVEL_DIFF[clamped]!;
}

export function pf2eBudgetThresholds(partySize: number): Record<string, number> {
  const delta = partySize - 4;
  return {
    trivial: BASE_BUDGET_4.trivial + delta * PER_PC.trivial,
    low: BASE_BUDGET_4.low + delta * PER_PC.low,
    moderate: BASE_BUDGET_4.moderate + delta * PER_PC.moderate,
    severe: BASE_BUDGET_4.severe + delta * PER_PC.severe,
    extreme: BASE_BUDGET_4.extreme + delta * PER_PC.extreme,
  };
}

function tierFor(xp: number, t: Record<string, number>): string {
  if (xp >= (t.extreme ?? Infinity)) return 'extreme';
  if (xp >= (t.severe ?? Infinity)) return 'severe';
  if (xp >= (t.moderate ?? Infinity)) return 'moderate';
  if (xp >= (t.low ?? Infinity)) return 'low';
  return 'trivial';
}

export function pf2eEncounterBudget(
  monsters: BudgetMonster[],
  party: BudgetPartyMember[],
): Difficulty {
  const partySize = Math.max(1, party.length);
  // GM Core builds on one party level; a mixed party uses its rounded mean.
  const partyLevel = Math.round(
    party.reduce((sum, p) => sum + p.level, 0) / partySize,
  );

  const rawXp = monsters.reduce((sum, m) => {
    if (m.xp != null) return sum + m.xp;
    const parsed = m.level ?? Number(m.cr ?? 0);
    const level = Number.isFinite(parsed) ? parsed : partyLevel;
    return sum + creatureXpForLevelDiff(level, partyLevel);
  }, 0);

  const thresholds = pf2eBudgetThresholds(partySize);

  return {
    rawXp,
    adjustedXp: rawXp,
    thresholds,
    tier: tierFor(rawXp, thresholds),
  };
}
