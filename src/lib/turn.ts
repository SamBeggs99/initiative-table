import {
  expireConditionsAtTurnEnd,
  expireConditionsForRound,
  processRecharges,
} from './combat';
import type { SystemAdapter } from '../systems';
import type { Combatant, CombatState, LogEntry } from '../types';

type LogPush = Pick<LogEntry, 'message' | 'kind'>;

function applyTurnStart(
  combatant: Combatant,
  adapter: SystemAdapter,
): { combatant: Combatant; logs: LogPush[] } {
  let next = adapter.onTurnStart(combatant);
  const logs: LogPush[] = [];
  const recharge = processRecharges(next.limitedUses);
  next = { ...next, limitedUses: recharge.limitedUses };
  for (const message of recharge.log) {
    logs.push({ message: `${next.name}: ${message}`, kind: 'system' });
  }
  return { combatant: next, logs };
}

/**
 * Should the turn order stop on this combatant?
 *
 * A slain enemy is out of the fight, and stopping on it every round is pure
 * friction — the DM presses Next, reads a name that cannot act, presses Next
 * again. It stays on the tape (the DM may still want its stat block, its loot,
 * or to heal it back up) but the clock walks past it.
 *
 * A downed PC is the opposite case: at 0 HP they are dying, not gone, and their
 * turn is exactly when death saves happen. Never skip them.
 *
 * A PC who is out cold is the exception to that exception — knocked out by
 * non-lethal damage, they are stable with nothing to roll, so stopping on
 * them each round is the same friction as stopping on a corpse.
 *
 * Lair actions have no HP to lose and always act.
 */
export function isSkippableTurn(c: Combatant): boolean {
  if (c.kind === 'lair') return false;
  if (c.kind === 'pc') return c.hp <= 0 && c.unconscious === true;
  return c.hp <= 0;
}

/**
 * The next index the clock should land on, walking past slain enemies.
 *
 * Falls back to the plain next slot when everything ahead is skippable, so a
 * tape of nothing but corpses still advances by one rather than looping
 * forever. `wrapped` reports whether the walk crossed the end of the list,
 * because that is what bumps the round.
 */
export function nextActiveIndex(
  combatants: Combatant[],
  from: number,
): { index: number; wrapped: boolean; skipped: Combatant[] } {
  const n = combatants.length;
  if (n === 0) return { index: 0, wrapped: false, skipped: [] };

  const skipped: Combatant[] = [];
  let wrapped = false;
  let index = from + 1;
  if (index >= n) {
    index = 0;
    wrapped = true;
  }

  // At most one lap, so an all-dead tape cannot spin.
  for (let step = 0; step < n; step += 1) {
    const candidate = combatants[index]!;
    if (!isSkippableTurn(candidate)) {
      return { index, wrapped, skipped };
    }
    skipped.push(candidate);
    index += 1;
    if (index >= n) {
      index = 0;
      wrapped = true;
    }
  }

  const plain = from + 1 >= n ? 0 : from + 1;
  return { index: plain, wrapped: from + 1 >= n, skipped: [] };
}

/**
 * Advance initiative: end current turn (condition expiry + valued ticks),
 * maybe bump round (round-based expiry), start next (reset resources + recharge rolls).
 */
export function advanceCombatTurn(
  combat: CombatState,
  adapter: SystemAdapter,
): { combat: CombatState; logs: LogPush[] } {
  const logs: LogPush[] = [];
  if (combat.combatants.length === 0) {
    return { combat, logs };
  }

  let combatants = [...combat.combatants];
  const current = combatants[combat.turnIndex];

  if (current && combat.started) {
    // Conditions that end at the end of this combatant's turn (on anyone)
    combatants = combatants.map((c) => {
      const { conditions, expired } = expireConditionsAtTurnEnd(c, current.id);
      for (const name of expired) {
        logs.push({
          message: `${c.name}: ${name} ends (end of ${current.name}'s turn)`,
          kind: 'condition',
        });
      }
      return { ...c, conditions };
    });

    const self = combatants[combat.turnIndex]!;
    const ended = adapter.onTurnEnd(self);
    combatants[combat.turnIndex] = ended.combatant;
    for (const name of ended.expired) {
      logs.push({ message: `${self.name}: ${name} ends`, kind: 'condition' });
    }
  }

  const step = nextActiveIndex(combatants, combat.turnIndex);
  const turnIndex = step.index;
  let round = combat.round;
  for (const dead of step.skipped) {
    logs.push({
      message: `${dead.name} is down — turn skipped`,
      kind: 'system',
    });
    // A skipped turn still ends: whatever was set to last until then lapses.
    combatants = combatants.map((c) => {
      const { conditions, expired } = expireConditionsAtTurnEnd(c, dead.id);
      for (const name of expired) {
        logs.push({
          message: `${c.name}: ${name} ends (end of ${dead.name}'s turn)`,
          kind: 'condition',
        });
      }
      return expired.length ? { ...c, conditions } : c;
    });
  }
  if (step.wrapped) {
    round += 1;
    combatants = combatants.map((c) => {
      const { conditions, expired } = expireConditionsForRound(c, round);
      for (const name of expired) {
        logs.push({
          message: `${c.name}: ${name} ends (round ${round})`,
          kind: 'condition',
        });
      }
      return { ...c, conditions };
    });
  }

  const active = combatants[turnIndex];
  if (active) {
    const started = applyTurnStart(active, adapter);
    combatants[turnIndex] = started.combatant;
    logs.push(...started.logs);
  }

  logs.push({
    message: `Round ${round} — ${active?.name ?? '—'}`,
    kind: 'turn',
  });

  return {
    combat: {
      ...combat,
      turnIndex,
      round,
      combatants,
      started: true,
    },
    logs,
  };
}

/**
 * Keep the active turn on the same combatant when someone earlier in the order
 * is removed. When the active combatant is removed, the next one slides into
 * their slot (wrapping to 0 if they were last).
 */
export function turnIndexAfterRemove(
  length: number,
  turnIndex: number,
  removedIndex: number,
): number {
  if (removedIndex < 0 || length <= 0) return Math.max(0, turnIndex);
  if (length === 1) return 0;
  const nextLen = length - 1;
  if (removedIndex < turnIndex) return turnIndex - 1;
  if (removedIndex > turnIndex) return Math.min(turnIndex, nextLen - 1);
  return turnIndex >= nextLen ? 0 : turnIndex;
}

/**
 * Take a combatant out of the fight.
 *
 * Conditions timed to the end of their turn lapse with them, since that turn
 * will never come. If it was their turn in a running fight, the turn passes on
 * exactly as Next would pass it — round bump, round expiry and turn-start for
 * whoever is up — rather than the next combatant sliding into the slot cold.
 */
export function removeFromCombat(
  combat: CombatState,
  id: string,
  adapter: SystemAdapter,
): { combat: CombatState; logs: LogPush[] } {
  const removedIndex = combat.combatants.findIndex((c) => c.id === id);
  if (removedIndex < 0) return { combat, logs: [] };
  const removed = combat.combatants[removedIndex]!;
  const others = combat.combatants.filter((c) => c.id !== id);
  const isActiveTurn =
    combat.started && removedIndex === combat.turnIndex && others.length > 0;

  if (isActiveTurn) {
    const step = nextActiveIndex(combat.combatants, removedIndex);
    if (step.index !== removedIndex) {
      const advanced = advanceCombatTurn(combat, adapter);
      const combatants = advanced.combat.combatants.filter((c) => c.id !== id);
      const landed = advanced.combat.turnIndex;
      return {
        combat: {
          ...advanced.combat,
          combatants,
          turnIndex: landed > removedIndex ? landed - 1 : landed,
        },
        logs: advanced.logs,
      };
    }
  }

  const logs: LogPush[] = [];
  const combatants = others.map((c) => {
    const { conditions, expired } = expireConditionsAtTurnEnd(c, id);
    for (const name of expired) {
      logs.push({
        message: `${c.name}: ${name} ends (${removed.name} left the fight)`,
        kind: 'condition',
      });
    }
    return expired.length ? { ...c, conditions } : c;
  });
  return {
    combat: {
      ...combat,
      combatants,
      turnIndex: turnIndexAfterRemove(
        combat.combatants.length,
        combat.turnIndex,
        removedIndex,
      ),
    },
    logs,
  };
}

export function beginCombat(
  combatants: Combatant[],
  adapter: SystemAdapter,
  prior?: Pick<CombatState, 'loot' | 'sourceEncounterName'>,
): { combat: CombatState; logs: LogPush[] } {
  const logs: LogPush[] = [];
  let list = [...combatants];
  if (list[0]) {
    const started = applyTurnStart(list[0], adapter);
    list[0] = started.combatant;
    logs.push(...started.logs);
  }
  logs.push({ message: 'Combat started', kind: 'system' });
  return {
    combat: {
      round: 1,
      turnIndex: 0,
      started: true,
      combatants: list,
      // Callers used to forget this and silently drop planned loot.
      loot: prior?.loot ?? [],
      sourceEncounterName: prior?.sourceEncounterName,
    },
    logs,
  };
}
