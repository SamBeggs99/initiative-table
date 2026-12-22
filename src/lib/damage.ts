import type { Combatant } from '../types';

/** Whole, non-negative amount; anything non-finite (a blank field's NaN) is 0. */
function wholeAmount(n: number): number {
  return Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
}

/**
 * `nonLethal` is the pulled punch: the blow that would drop them instead
 * knocks them out. Only the hit that *takes* them to 0 decides it, so a
 * lethal blow landing on someone already out cold finishes the job, and a
 * non-lethal blow on a creature already dying does not quietly stabilise it.
 */
export function applyDamage(
  combatant: Combatant,
  amount: number,
  opts?: { nonLethal?: boolean; deathSaves?: boolean; dyingWounded?: boolean },
): Pick<Combatant, 'hp' | 'tempHp' | 'unconscious'> &
  Partial<Pick<Combatant, 'deathSaves' | 'dying'>> {
  const dmg = wholeAmount(amount);
  let remaining = dmg;
  let { tempHp, hp } = combatant;

  if (tempHp > 0) {
    const absorbed = Math.min(tempHp, remaining);
    tempHp -= absorbed;
    remaining -= absorbed;
  }

  const wasStanding = hp > 0;
  const hpBefore = hp;
  hp = Math.max(0, hp - remaining);

  let unconscious = combatant.unconscious === true;
  if (hp > 0) {
    unconscious = false;
  } else if (opts?.nonLethal) {
    // Dropping them is what knocks them out; once down, further pulled
    // punches change nothing.
    if (wasStanding) unconscious = true;
  } else if (wasStanding || remaining > 0) {
    // A real blow that lands on them takes the knockout off the table.
    unconscious = false;
  }

  // 5e death saves: a PC hit while at 0 HP takes a failure, and damage that
  // overflows 0 by their max HP or more kills outright. A pulled punch that
  // drops them is a knockout instead, and only real damage counts.
  if (opts?.deathSaves && combatant.kind === 'pc' && hp <= 0 && remaining > 0) {
    const knockedOut = opts.nonLethal && wasStanding;
    if (!knockedOut) {
      const prev = combatant.deathSaves ?? { successes: 0, failures: 0 };
      const overflow = remaining - hpBefore;
      const failures =
        overflow >= combatant.maxHp
          ? 3
          : wasStanding
            ? prev.failures
            : Math.min(3, prev.failures + 1);
      if (failures !== prev.failures) {
        return { hp, tempHp, unconscious, deathSaves: { ...prev, failures } };
      }
    }
  }

  // PF2e dying (GM Core / Player Core): dropping to 0 HP is Dying 1 plus your
  // Wounded value; damage while already dying adds 1; a single blow of at
  // least double max HP kills outright. A pulled punch that drops them is a
  // knockout instead, and only real damage counts.
  if (opts?.dyingWounded && combatant.kind === 'pc' && hp <= 0 && remaining > 0) {
    const knockedOut = opts.nonLethal && wasStanding;
    if (!knockedOut) {
      const threshold = pf2eDeathThreshold(combatant);
      const prev = combatant.dying ?? 0;
      const raw =
        dmg >= combatant.maxHp * 2
          ? threshold
          : prev > 0
            ? prev + 1
            : 1 + (combatant.wounded ?? 0);
      return { hp, tempHp, unconscious, dying: Math.min(threshold, raw) };
    }
  }

  return { hp, tempHp, unconscious };
}

/** The Dying value that kills: 4, less the Doomed value (never below 1). */
export function pf2eDeathThreshold(c: Pick<Combatant, 'conditions'>): number {
  const doomed =
    c.conditions.find((cond) => cond.name.toLowerCase() === 'doomed')?.value ?? 0;
  return Math.max(1, 4 - doomed);
}

/** Dying has reached the death threshold. */
export function isPf2eDead(c: Pick<Combatant, 'conditions' | 'dying'>): boolean {
  return (c.dying ?? 0) > 0 && (c.dying ?? 0) >= pf2eDeathThreshold(c);
}

/**
 * Losing the Dying condition, however it goes (healing, a recovery check, a
 * revive), raises Wounded by 1.
 */
function loseDying(
  c: Pick<Combatant, 'dying' | 'wounded'>,
): Pick<Combatant, 'dying' | 'wounded'> {
  if ((c.dying ?? 0) <= 0) return {};
  return { dying: 0, wounded: (c.wounded ?? 0) + 1 };
}

export type RecoveryDegree = 'critical-success' | 'success' | 'failure' | 'critical-failure';

/**
 * PF2e recovery check: a flat check against DC 10 + current Dying. Critical
 * success drops Dying by 2, success by 1, failure raises it by 1 and critical
 * failure by 2. A natural 20 or 1 shifts the degree one step. Reaching 0
 * loses Dying (and gains Wounded); reaching the threshold is death.
 */
export function resolveRecoveryCheck(
  c: Pick<Combatant, 'dying' | 'wounded' | 'conditions'>,
  roll: number,
): {
  degree: RecoveryDegree;
  dc: number;
  dying: number;
  wounded: number;
  outcome: 'stable' | 'dying' | 'dead';
} {
  const current = Math.max(1, c.dying ?? 1);
  const dc = 10 + current;
  const ladder: RecoveryDegree[] = [
    'critical-failure',
    'failure',
    'success',
    'critical-success',
  ];
  let step = roll >= dc + 10 ? 3 : roll >= dc ? 2 : roll <= dc - 10 ? 0 : 1;
  if (roll === 20) step = Math.min(3, step + 1);
  if (roll === 1) step = Math.max(0, step - 1);
  const degree = ladder[step]!;
  const delta = { 'critical-success': -2, success: -1, failure: 1, 'critical-failure': 2 }[degree];
  const threshold = pf2eDeathThreshold(c);
  const wounded = c.wounded ?? 0;
  const raw = current + delta;
  if (raw <= 0) {
    return { degree, dc, dying: 0, wounded: wounded + 1, outcome: 'stable' };
  }
  const dying = Math.min(threshold, raw);
  return { degree, dc, dying, wounded, outcome: dying >= threshold ? 'dead' : 'dying' };
}

export function applyHealing(
  combatant: Combatant,
  amount: number,
): Pick<Combatant, 'hp' | 'deathSaves' | 'unconscious'> &
  Partial<Pick<Combatant, 'dying' | 'wounded'>> {
  const heal = wholeAmount(amount);
  const wasDown = combatant.hp <= 0 && combatant.kind === 'pc';
  // Real HP only — never over max, never converted into temp HP.
  const hp = Math.min(combatant.maxHp, combatant.hp + heal);

  return {
    hp,
    deathSaves: wasDown && hp > 0
      ? { successes: 0, failures: 0 }
      : combatant.deathSaves,
    // Back above 0 is back on their feet, however they went down.
    unconscious: hp > 0 ? false : combatant.unconscious,
    // PF2e: healed above 0 loses Dying, which raises Wounded.
    ...(wasDown && hp > 0 ? loseDying(combatant) : {}),
  };
}

/**
 * Back on their feet. The way out of 0 HP that is not "type a heal number":
 * one click returns a dead enemy or a downed hero at `hp`, clearing the
 * death saves, the PF2e dying counter and the knockout alike.
 */
export function revive(
  combatant: Combatant,
  hp = 1,
): Pick<Combatant, 'hp' | 'deathSaves' | 'unconscious' | 'dying'> &
  Partial<Pick<Combatant, 'wounded'>> {
  return {
    hp: Math.max(1, Math.min(combatant.maxHp, Math.floor(hp))),
    deathSaves: { successes: 0, failures: 0 },
    unconscious: false,
    ...(combatant.dying != null ? { dying: 0 } : {}),
    // Back up from Dying in PF2e still leaves them Wounded.
    ...loseDying(combatant),
  };
}

/** Down but not dying — knocked out rather than killed. */
export function isOutCold(c: Pick<Combatant, 'hp' | 'unconscious'>): boolean {
  return c.hp <= 0 && c.unconscious === true;
}

export type TempHpOp = 'set' | 'add';

/** `t8` replaces temp HP. `*5` adds. Never goes below 0. */
export function applyTempHp(
  current: number,
  amount: number,
  op: TempHpOp = 'set',
): number {
  if (!Number.isFinite(amount)) return wholeAmount(current);
  if (op === 'add') return wholeAmount(current + amount);
  return wholeAmount(amount);
}

export function setTempHp(amount: number): number {
  return applyTempHp(0, amount, 'set');
}

export function concentrationDC(dmg: number): number {
  return Math.max(10, Math.floor(wholeAmount(dmg) / 2));
}

export function isBloodied(c: Pick<Combatant, 'hp' | 'maxHp'>): boolean {
  return c.hp > 0 && c.hp <= c.maxHp / 2;
}
