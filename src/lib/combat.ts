import { DAMAGE_TYPES } from './damage-types';
import { resolveDamageExpr, rollExpression } from './dice';
import { isBloodied, type TempHpOp } from './damage';
import { LEGENDARY_RESISTANCE } from './parse';
import { abilityModifier } from './statblock-derived';
import { newId } from './uuid';
import type { Ability, ActiveCondition, Combatant, LimitedUse } from '../types';
import type { SystemAdapter } from '../systems/types';

/**
 * Fill blank initiatives before sorting into the turn order.
 * Respects the campaign's initiativeMode (group / each / blank) and the
 * system's own initiative rule.
 */
export function fillMissingInitiatives(
  combatants: Combatant[],
  mode: 'group' | 'each' | 'blank',
  adapter: Pick<SystemAdapter, 'initiative' | 'initiativeIsRolled'>,
): Combatant[] {
  if (mode === 'blank') return combatants;
  // Systems that read initiative off a static score have nothing to
  // group-roll, so mode collapses to the same answer either way.
  if (!adapter.initiativeIsRolled) {
    return combatants.map((c) =>
      c.initiative == null ? { ...c, initiative: adapter.initiative(c) } : c,
    );
  }
  if (mode === 'group') {
    const groupRoll = rollExpression('d20').total;
    return combatants.map((c) =>
      c.initiative == null
        ? { ...c, initiative: groupRoll + initiativeModFromCombatant(c) }
        : c,
    );
  }
  return combatants.map((c) =>
    c.initiative == null ? { ...c, initiative: adapter.initiative(c) } : c,
  );
}

export type HpFieldParsed = {
  kind: 'damage' | 'heal' | 'temp';
  amount: number;
  tempOp?: TempHpOp;
};

export function parseDamageField(raw: string): HpFieldParsed | null {
  const t = raw.trim().toLowerCase();
  if (!t) return null;
  if (t.startsWith('*') || t.startsWith('×')) {
    const n = Number(t.slice(1).trim());
    if (!Number.isFinite(n)) return null;
    return { kind: 'temp', amount: Math.abs(n), tempOp: 'add' };
  }
  if (t.startsWith('t')) {
    const n = Number(t.slice(1).trim());
    if (!Number.isFinite(n)) return null;
    return { kind: 'temp', amount: Math.abs(n), tempOp: 'set' };
  }
  if (t.startsWith('h') || t.startsWith('+')) {
    const n = Number(t.slice(1).trim());
    if (!Number.isFinite(n)) return null;
    return { kind: 'heal', amount: Math.abs(n) };
  }
  // `-12` is damage (same as `12`). applyDamage clamps negatives to 0, so
  // we have to strip the sign here or the field silently no-ops.
  const body = t.startsWith('-') ? t.slice(1).trim() : t;
  const n = Number(body);
  if (!Number.isFinite(n)) return null;
  return { kind: 'damage', amount: Math.abs(n) };
}

/**
 * Combat-row HP field syntax. Shown in Ctrl+K and the `?` cheat sheet so the
 * tape itself can stay empty (no placeholder ghost text).
 */
export const HP_FIELD_LEGEND: { keys: string; action: string }[] = [
  { keys: '12 or -12', action: 'Damage (temp HP first)' },
  { keys: '+8 or h8', action: 'Heal, capped at max HP' },
  { keys: '*5', action: 'Add 5 temp HP' },
  { keys: 't8', action: 'Replace temp HP with 8' },
  { keys: '2d6+3', action: 'Roll dice as damage' },
  { keys: '12 fire', action: 'Damage of that type' },
];

/**
 * Row / selection HP field: `12` / `-12` damage, `h12` / `+12` heal (capped
 * at max HP), `*5` add temp, `t8` replace temp, or a dice expr (`2d6+3`
 * damage, `+2d8` heal, `*2d4` temp). Optional trailing type (`12 fire`).
 */
export function resolveHpField(raw: string): {
  kind: 'damage' | 'heal' | 'temp';
  amount: number;
  tempOp?: TempHpOp;
  detail?: string;
  type?: string;
} | null {
  const { expr, type } = splitDamageTypeSuffix(raw);
  if (!expr) return null;
  const parsed = parseDamageField(expr);
  if (parsed) return type ? { ...parsed, type } : parsed;

  const healPrefix = /^[h+]/i.test(expr);
  const starTemp = expr.startsWith('*') || expr.startsWith('×');
  const tTemp = /^t/i.test(expr);
  const dmgPrefix = expr.startsWith('-');
  const body =
    healPrefix || starTemp || tTemp || dmgPrefix ? expr.slice(1).trim() : expr;
  if (!body) return null;
  if (tTemp) return null;

  try {
    const rolled = resolveDamageExpr(body);
    if (starTemp) {
      return {
        kind: 'temp',
        amount: Math.max(0, rolled.total),
        tempOp: 'add',
        detail: rolled.detail,
      };
    }
    return {
      kind: healPrefix ? 'heal' : 'damage',
      amount: Math.max(0, rolled.total),
      detail: rolled.detail,
      type: healPrefix ? undefined : type,
    };
  } catch {
    return null;
  }
}

const DAMAGE_TYPE_SUFFIX = new RegExp(
  `^(.*?)(?:\\s+(${DAMAGE_TYPES.join('|')}))$`,
  'i',
);

/** Pull a known damage type off the end of a HP field (`8d6 fire`). */
export function splitDamageTypeSuffix(raw: string): { expr: string; type?: string } {
  const t = raw.trim();
  if (!t) return { expr: '' };
  const m = DAMAGE_TYPE_SUFFIX.exec(t);
  if (!m) return { expr: t };
  return { expr: (m[1] ?? '').trim(), type: m[2]?.toLowerCase() };
}

export function abilityModFromCombatant(c: Combatant, ability: Ability): number {
  const score = c.statBlock?.abilities[ability] ?? (ability === 'dex' ? c.dex : 10);
  const bonus = c.statBlock?.abilityBonuses?.[ability] ?? 0;
  return abilityModifier(score) + bonus;
}

/**
 * What a save actually rolls at.
 *
 * A printed save is a total — "Dex +7" on an owlbear is the whole bonus, not a
 * proficiency to stack on the Dex modifier — so it replaces the ability mod
 * rather than adding to it. A manual overlay (Bless, a shield spell) is the
 * one thing that does stack, because that is what the overlay is for.
 */
export function saveModFromCombatant(c: Combatant, ability: Ability): number {
  const printed = c.statBlock?.saves?.[ability];
  if (printed == null) return abilityModFromCombatant(c, ability);
  return printed + (c.statBlock?.abilityBonuses?.[ability] ?? 0);
}

/**
 * A new hit point ceiling, with the current total kept underneath it.
 *
 * Only ever called when the number has settled. Clamping on each keystroke
 * reads the half-typed number as the real one: retyping a 42 ceiling as 50
 * passes through 5, drags the current total down with it, and the second
 * keystroke cannot put back what the first threw away.
 */
export function withMaxHp(
  c: Pick<Combatant, 'hp' | 'maxHp'>,
  maxHp: number,
): { hp: number; maxHp: number } {
  const next = Math.max(1, Math.floor(maxHp));
  return { maxHp: next, hp: Math.min(c.hp, next) };
}

/** Dex modifier plus whatever flat initiative bonus the creature carries. */
export function initiativeModFromCombatant(c: Combatant): number {
  return abilityModFromCombatant(c, 'dex') + (c.initiativeBonus ?? 0);
}

export function rollAbilitySave(
  c: Combatant,
  ability: Ability,
): { roll: number; total: number; mod: number } {
  const mod = saveModFromCombatant(c, ability);
  const roll = rollExpression('d20').total;
  return { roll, mod, total: roll + mod };
}

export type DeathSaveOutcome =
  | { kind: 'success'; successes: number; failures: number }
  | { kind: 'failure'; successes: number; failures: number }
  | { kind: 'revive'; hp: 1; successes: 0; failures: 0 }
  | { kind: 'dead'; successes: number; failures: number };

export function resolveDeathSave(
  current: { successes: number; failures: number },
  roll: number,
): DeathSaveOutcome {
  if (roll === 20) {
    return { kind: 'revive', hp: 1, successes: 0, failures: 0 };
  }
  if (roll === 1) {
    const failures = Math.min(3, current.failures + 2);
    return failures >= 3
      ? { kind: 'dead', successes: current.successes, failures }
      : { kind: 'failure', successes: current.successes, failures };
  }
  if (roll >= 10) {
    const successes = Math.min(3, current.successes + 1);
    return { kind: 'success', successes, failures: current.failures };
  }
  const failures = Math.min(3, current.failures + 1);
  return failures >= 3
    ? { kind: 'dead', successes: current.successes, failures }
    : { kind: 'failure', successes: current.successes, failures };
}

/** Parse recharge string "5-6" or "6" — roll d6, true if recharged. */
export function rollRecharge(recharge: string): { roll: number; success: boolean } {
  const cleaned = recharge.replace(/\s+/g, '');
  const range = cleaned.match(/^(\d)-(\d)$/);
  const single = cleaned.match(/^(\d)$/);
  const roll = rollExpression('d6').total;
  if (range) {
    const lo = Number(range[1]);
    const hi = Number(range[2]);
    return { roll, success: roll >= lo && roll <= hi };
  }
  if (single) {
    const n = Number(single[1]);
    return { roll, success: roll >= n };
  }
  return { roll, success: false };
}

export function processRecharges(
  limitedUses: LimitedUse[],
): { limitedUses: LimitedUse[]; log: string[] } {
  const log: string[] = [];
  const next = limitedUses.map((u) => {
    if (!u.recharge || u.recharge === 'rest' || u.recharge === 'short') return u;
    if (u.used <= 0) return u;
    const { roll, success } = rollRecharge(u.recharge);
    log.push(
      success
        ? `${u.name} recharges on ${roll} (needed ${u.recharge})`
        : `${u.name} fails to recharge (${roll}, needed ${u.recharge})`,
    );
    return success ? { ...u, used: 0 } : u;
  });
  return { limitedUses: next, log };
}

/**
 * Fold a duplicated Legendary Resistance pool back into the one counter.
 *
 * Creatures built before the two were told apart carry the count in both
 * places at once — `legendaryResistance` and a limited-use entry of the same
 * name — and neither budges when the other is spent. Fixing where they come
 * from does nothing for the lich already standing on somebody's tape, so this
 * runs over what was saved.
 *
 * The higher `used` wins. Until the LR pip became clickable the limited-use
 * pip was the only one a DM could press, so its count is usually the true one;
 * and of the two ways to guess wrong, handing a lich back a resistance it has
 * already burned is the one that changes what happens at the table. The max
 * comes from the dedicated field when it has one, which keeps an explicit
 * number the DM typed, and from the pool when it does not, which is how a
 * campaign saved before the dedicated field existed keeps its count at all.
 */
export function foldLegendaryResistance(c: Combatant): Combatant {
  // A hand-edited or very old save can be missing either field; fill them in
  // rather than throwing on the way into the app.
  const limitedUses = Array.isArray(c.limitedUses) ? c.limitedUses : [];
  const current = c.legendaryResistance ?? { max: 0, used: 0 };
  const dupe = limitedUses.find((u) => u.name === LEGENDARY_RESISTANCE);
  if (!dupe) {
    return c.limitedUses === limitedUses && c.legendaryResistance === current
      ? c
      : { ...c, limitedUses, legendaryResistance: current };
  }
  // An explicit 0 on the block is the DM saying "no resistances": drop the
  // stray pool rather than promoting it into the dedicated counter.
  const explicitZero = c.statBlock?.legendaryResistancePerDay === 0;
  const max = explicitZero ? 0 : current.max > 0 ? current.max : dupe.max;
  return {
    ...c,
    legendaryResistance: {
      max,
      used: Math.min(max, Math.max(current.used, dupe.used)),
    },
    limitedUses: limitedUses.filter((u) => u.name !== LEGENDARY_RESISTANCE),
  };
}

export function expireConditionsAtTurnEnd(
  combatant: Combatant,
  endingCombatantId: string,
): { conditions: ActiveCondition[]; expired: string[] } {
  const expired: string[] = [];
  const conditions = combatant.conditions.filter((cond) => {
    if (cond.endsOnCombatantId === endingCombatantId) {
      expired.push(cond.name);
      return false;
    }
    return true;
  });
  return { conditions, expired };
}

export function expireConditionsForRound(
  combatant: Combatant,
  round: number,
): { conditions: ActiveCondition[]; expired: string[] } {
  const expired: string[] = [];
  const conditions = combatant.conditions.filter((cond) => {
    if (cond.endsOnRound != null && round >= cond.endsOnRound) {
      expired.push(cond.name);
      return false;
    }
    return true;
  });
  return { conditions, expired };
}

export type ResistanceTier = 'normal' | 'resistant' | 'immune' | 'vulnerable';

export function resistanceTier(
  combatant: Combatant,
  damageType: string,
): ResistanceTier {
  const type = damageType.toLowerCase().trim();
  if (!type) return 'normal';
  const block = combatant.statBlock;
  if (!block) return 'normal';
  if (block.immunities?.toLowerCase().includes(type)) return 'immune';
  if (block.resistances?.toLowerCase().includes(type)) return 'resistant';
  if (block.vulnerabilities?.toLowerCase().includes(type)) return 'vulnerable';
  return 'normal';
}

/** Halve / double / zero a hit after looking up the target's damage traits. */
export function applyResistance(base: number, tier: ResistanceTier): number {
  return damageAfterSave({
    baseDamage: base,
    saved: false,
    halfOnSuccess: false,
    tier,
  });
}

/** Apply full or half damage after a save, then resistance/vulnerability. */
export function damageAfterSave(opts: {
  baseDamage: number;
  saved: boolean;
  halfOnSuccess: boolean;
  tier: ResistanceTier;
}): number {
  let dmg = opts.baseDamage;
  if (opts.saved && opts.halfOnSuccess) dmg = Math.floor(dmg / 2);
  if (opts.saved && !opts.halfOnSuccess) dmg = 0;
  if (opts.tier === 'immune') return 0;
  if (opts.tier === 'resistant') dmg = Math.floor(dmg / 2);
  if (opts.tier === 'vulnerable') dmg = dmg * 2;
  return Math.max(0, dmg);
}

/** Bands match hiddenHpLabel: healthy / bloodied / badly bloodied / dead. */
export function hpBarTone(c: Pick<Combatant, 'hp' | 'maxHp'>): 'green' | 'amber' | 'red' | 'empty' {
  if (c.hp <= 0 || c.maxHp <= 0) return 'empty';
  const pct = c.hp / c.maxHp;
  if (pct > 0.5) return 'green';
  if (pct <= 0.25) return 'red';
  return 'amber';
}

/**
 * What a row *is*, for at-a-glance colour coding. Deliberately structural —
 * it reports where the combatant came from, never a guess about allegiance.
 */
export type CombatantRole = 'pc' | 'npc' | 'monster' | 'lair';

export function combatantRole(
  c: Pick<Combatant, 'kind' | 'sourceNpcId'>,
): CombatantRole {
  if (c.kind === 'lair') return 'lair';
  if (c.kind === 'pc') return 'pc';
  return c.sourceNpcId ? 'npc' : 'monster';
}

export const ROLE_LABEL: Record<CombatantRole, string> = {
  pc: 'Player character',
  npc: 'Roster NPC',
  monster: 'Creature',
  lair: 'Lair action',
};

export function hiddenHpLabel(c: Pick<Combatant, 'hp' | 'maxHp'>): string {
  if (c.hp <= 0) return 'Dead';
  if (c.hp <= c.maxHp * 0.25) return 'Badly bloodied';
  if (isBloodied(c)) return 'Bloodied';
  return 'Healthy';
}

/** The next free "Goblin B" / "Goblin 2", in whichever style the name already uses. */
export function duplicateName(name: string, taken: string[]): string {
  const used = new Set(taken);
  const lettered = /^(.*\S) ([A-Z])$/.exec(name);
  if (lettered) {
    for (let code = 65; code <= 90; code += 1) {
      const candidate = `${lettered[1]} ${String.fromCharCode(code)}`;
      if (!used.has(candidate)) return candidate;
    }
  }
  const base = lettered?.[1] ?? /^(.*\S) \d+$/.exec(name)?.[1] ?? name;
  let n = 2;
  while (used.has(`${base} ${n}`)) n += 1;
  return `${base} ${n}`;
}

/**
 * Another of the same creature, fresh: full HP and every resource back, on the
 * original's initiative. It drops the roster link, because two combatants
 * writing HP back to one NPC would overwrite each other.
 */
export function duplicateCombatant(c: Combatant, roster: Combatant[]): Combatant {
  const copy = structuredClone(c);
  return {
    ...copy,
    id: newId(),
    name: duplicateName(
      c.name,
      roster.map((r) => r.name),
    ),
    sourceNpcId: undefined,
    hp: c.maxHp,
    tempHp: 0,
    conditions: [],
    concentrating: false,
    reactionUsed: false,
    unconscious: undefined,
    deathSaves: { successes: 0, failures: 0 },
    limitedUses: copy.limitedUses.map((u) => ({ ...u, used: 0 })),
    legendaryActions: { ...copy.legendaryActions, used: 0 },
    legendaryResistance: { ...copy.legendaryResistance, used: 0 },
    spellSlots: Object.fromEntries(
      Object.entries(copy.spellSlots).map(([lvl, s]) => [lvl, { ...s, used: 0 }]),
    ),
    ...(c.actionsRemaining != null ? { actionsRemaining: 3, mapPenalty: 0 } : {}),
    ...(c.dying != null ? { dying: 0 } : {}),
    ...(c.wounded != null ? { wounded: 0 } : {}),
    ...(copy.focusPoints
      ? { focusPoints: { ...copy.focusPoints, current: copy.focusPoints.max } }
      : {}),
  };
}

export { applyTempHp, concentrationDC, type TempHpOp } from './damage';
