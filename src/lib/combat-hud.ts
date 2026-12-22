import { getSystemAdapter } from '../systems';
import type { BudgetMonster, Difficulty } from '../systems/types';
import type { Combatant, PartyMember, System } from '../types';
import { activeParty } from './party';

export interface CombatHudSummary {
  totalPcs: number;
  standingPcs: number;
  downedPcs: number;
  totalEnemies: number;
  livingEnemies: number;
  /** Threat calculated against all encounter monsters (initial fight difficulty). */
  initialDifficulty: Difficulty | null;
  /** Threat calculated against currently standing monsters. */
  remainingDifficulty: Difficulty | null;
}

function toBudgetMonsters(combatants: Combatant[]): BudgetMonster[] {
  return combatants
    .filter((c) => c.kind !== 'pc' && c.kind !== 'lair')
    .map((c) => ({
      cr: c.statBlock?.cr ?? '0',
      level: c.statBlock?.pf2e?.level,
    }));
}

export function computeCombatHudSummary(opts: {
  combatants: Combatant[];
  party: PartyMember[];
  system: System;
}): CombatHudSummary {
  const pcs = opts.combatants.filter((c) => c.kind === 'pc');
  const enemies = opts.combatants.filter(
    (c) => c.kind !== 'pc' && c.kind !== 'lair',
  );
  const standingPcs = pcs.filter((c) => c.hp > 0).length;
  const downedPcs = pcs.length - standingPcs;
  const livingEnemies = enemies.filter((c) => c.hp > 0).length;

  const adapter = getSystemAdapter(opts.system);
  const partyLevels = activeParty(opts.party).map((m) => ({
    level: m.level || 1,
  }));
  // Fall back to seated PCs if party roster is empty.
  const effectiveParty =
    partyLevels.length > 0
      ? partyLevels
      : pcs.map(() => ({ level: 1 }));

  const allMonsters = toBudgetMonsters(enemies);
  const aliveMonsters = toBudgetMonsters(enemies.filter((c) => c.hp > 0));

  const initialDifficulty =
    allMonsters.length > 0 && effectiveParty.length > 0
      ? adapter.encounterBudget(allMonsters, effectiveParty)
      : null;
  const remainingDifficulty =
    aliveMonsters.length > 0 && effectiveParty.length > 0
      ? adapter.encounterBudget(aliveMonsters, effectiveParty)
      : null;

  return {
    totalPcs: pcs.length,
    standingPcs,
    downedPcs,
    totalEnemies: enemies.length,
    livingEnemies,
    initialDifficulty,
    remainingDifficulty,
  };
}

export function threatBadgeTone(tier: string): string {
  switch (tier.toLowerCase()) {
    case 'deadly':
    case 'extreme':
      return 'border-damage/50 bg-damage/15 text-damage';
    case 'hard':
    case 'severe':
      return 'border-amber/50 bg-amber/15 text-amber';
    case 'medium':
    case 'moderate':
      return 'border-accent/45 bg-accent/14 text-accent';
    case 'easy':
    case 'low':
      return 'border-heal/40 bg-heal/12 text-heal';
    default:
      return 'border-border bg-panel-2/80 text-muted';
  }
}

export type CombatRowScale = 'hero' | 'spacious' | 'balanced' | 'dense';

/**
 * Pick a visual row scale based on how many combatants are on the table:
 * small skirmishes (1–4) showcase large headshots and airy spacing, while
 * large hordes (10+) tighten smoothly to keep the turn order scannable.
 */
export function combatRowScale(combatantCount: number): CombatRowScale {
  if (combatantCount <= 4) return 'hero';
  if (combatantCount <= 6) return 'spacious';
  if (combatantCount <= 9) return 'balanced';
  return 'dense';
}
