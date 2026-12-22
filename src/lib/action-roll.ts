import { entryDamageParts, formatDamageParts } from './damage-types';
import {
  resolveDamageExpr,
  rollWithAdvantage,
  type AdvantageMode,
  type RollResult,
} from './dice';
import {
  formatRoutine,
  multiattackRoutine,
  routineAttacks,
} from './multiattack';
import type { Entry } from '../types';

export interface RolledDamagePart {
  amount: number;
  type?: string;
  expr: string;
  detail: string;
}

export interface RolledSwing {
  name: string;
  attack?: {
    total: number;
    bonus: number;
    natural: number;
    rolls: number[];
    detail: string;
    isCrit: boolean;
    isFumble: boolean;
  };
  damageParts: RolledDamagePart[];
  totalDamage: number;
}

export interface ActionRollSummary {
  id: string;
  actorId: string;
  actorName: string;
  entry: Entry;
  mode: AdvantageMode;
  routineLabel?: string;
  swings: RolledSwing[];
  totalDamage: number;
  /** Aggregated damage parts by type (preserving order of first appearance). */
  damageByType: { amount: number; type?: string }[];
  hasAnyCrit: boolean;
  hasRoll: boolean;
}

function pickedNatural(rolls: number[], mode: AdvantageMode): number {
  if (rolls.length === 0) return 0;
  if (mode === 'adv') return Math.max(...rolls);
  if (mode === 'dis') return Math.min(...rolls);
  return rolls[0]!;
}

function rollSingleEntry(entry: Entry, mode: AdvantageMode): RolledSwing {
  let attack: RolledSwing['attack'];
  if (entry.attackBonus != null) {
    const res: RollResult = rollWithAdvantage(entry.attackBonus, mode);
    const natural = pickedNatural(res.rolls, mode);
    attack = {
      total: res.total,
      bonus: entry.attackBonus,
      natural,
      rolls: res.rolls,
      detail: res.detail,
      isCrit: natural === 20,
      isFumble: natural === 1,
    };
  }

  const rawParts = entryDamageParts(entry);
  const damageParts: RolledDamagePart[] = [];
  for (const part of rawParts) {
    try {
      const res = resolveDamageExpr(part.expr, {
        critDoubleDice: attack?.isCrit ?? false,
      });
      damageParts.push({
        amount: Math.max(0, res.total),
        type: part.type,
        expr: part.expr,
        detail: res.detail,
      });
    } catch {
      // Unparseable homebrew text falls back to silent reference.
    }
  }

  const totalDamage = damageParts.reduce((sum, p) => sum + p.amount, 0);
  return { name: entry.name, attack, damageParts, totalDamage };
}

function aggregateDamageByType(
  swings: RolledSwing[],
): { amount: number; type?: string }[] {
  const byType = new Map<string, { amount: number; type?: string }>();
  for (const swing of swings) {
    for (const part of swing.damageParts) {
      if (part.amount <= 0) continue;
      const key = part.type?.toLowerCase() ?? '__untyped__';
      const existing = byType.get(key);
      if (existing) {
        existing.amount += part.amount;
      } else {
        byType.set(key, { amount: part.amount, type: part.type });
      }
    }
  }
  return [...byType.values()];
}

/**
 * Roll a combatant's action (including Multiattack routines), respecting
 * advantage/disadvantage, natural 20 critical hit dice doubling, and typed
 * damage clauses.
 */
export function rollCombatAction(opts: {
  id: string;
  actorId: string;
  actorName: string;
  entry: Entry;
  actions: Entry[];
  mode?: AdvantageMode;
}): ActionRollSummary {
  const mode = opts.mode ?? 'flat';
  const routine = multiattackRoutine(opts.entry, opts.actions);
  const swings = routine
    ? routineAttacks(routine, opts.actions).map((e) => rollSingleEntry(e, mode))
    : [rollSingleEntry(opts.entry, mode)];

  const totalDamage = swings.reduce((sum, s) => sum + s.totalDamage, 0);
  const damageByType = aggregateDamageByType(swings);
  const hasAnyCrit = swings.some((s) => s.attack?.isCrit);
  const hasRoll = swings.some(
    (s) => s.attack != null || s.damageParts.length > 0,
  );

  return {
    id: opts.id,
    actorId: opts.actorId,
    actorName: opts.actorName,
    entry: opts.entry,
    mode,
    routineLabel: routine ? formatRoutine(routine) : undefined,
    swings,
    totalDamage,
    damageByType,
    hasAnyCrit,
    hasRoll,
  };
}

/** Format one rolled swing as a crisp session-log line. */
export function formatSwingLogLine(swing: RolledSwing): string {
  const parts: string[] = [swing.name];
  if (swing.attack) {
    const tag = swing.attack.isCrit
      ? ' CRIT!'
      : swing.attack.isFumble
        ? ' NAT 1'
        : '';
    parts.push(`to hit ${swing.attack.total}${tag} (${swing.attack.detail})`);
  }
  if (swing.damageParts.length > 0) {
    const dmgSummary = swing.damageParts
      .map((p) => (p.type ? `${p.amount} ${p.type}` : `${p.amount}`))
      .join(' + ');
    parts.push(`dmg ${dmgSummary}`);
  }
  return parts.join(' · ');
}

/** Format a human-readable reference line when an action has no rollable stats. */
export function formatActionReference(entry: Entry): string {
  const offense =
    entry.attackBonus != null
      ? ` ${entry.attackBonus >= 0 ? '+' : ''}${entry.attackBonus}`
      : '';
  const damageLine = formatDamageParts(entryDamageParts(entry));
  return `${entry.name}${offense}${damageLine ? ` — ${damageLine}` : ''}`;
}
