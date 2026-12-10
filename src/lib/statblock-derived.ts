import { averageOf } from './dice';
import {
  LEGENDARY_RESISTANCE,
  parseLegendaryCount,
  parseLimitedUses,
} from './parse';
import type { Ability, Entry, StatBlock, System } from '../types';
import { newHomebrewId, slugifyName } from './bestiary/ids';

export function abilityModifier(score: number): number {
  return Math.floor((score - 10) / 2);
}

export function formatModifier(mod: number): string {
  return mod >= 0 ? `+${mod}` : `${mod}`;
}

/** Hand-applied modifier on top of the printed score. Not an ability-score bump. */
export const ABILITY_BONUS_MIN = -5;
export const ABILITY_BONUS_MAX = 5;

export function abilityBonusOf(
  bonuses: Partial<Record<Ability, number>> | undefined,
  ab: Ability,
): number {
  return bonuses?.[ab] ?? 0;
}

export function adjustAbilityBonus(
  bonuses: Partial<Record<Ability, number>> | undefined,
  ab: Ability,
  delta: number,
): Partial<Record<Ability, number>> | undefined {
  const nextValue = Math.min(
    ABILITY_BONUS_MAX,
    Math.max(ABILITY_BONUS_MIN, abilityBonusOf(bonuses, ab) + delta),
  );
  const next: Partial<Record<Ability, number>> = { ...bonuses };
  if (nextValue === 0) delete next[ab];
  else next[ab] = nextValue;
  return Object.keys(next).length > 0 ? next : undefined;
}

/**
 * The 5e ability line: score with the modifier in brackets.
 * Example: score 9 → "9 (−1)". Optional `bonus` is a manual modifier overlay.
 */
export function formatAbilityScore(score: number, bonus = 0): string {
  return `${score} (${formatModifier(abilityModifier(score) + bonus)})`;
}

/**
 * Ability as the system writes it: "18 (+4)" for 5e, "+4" for PF2e, whose
 * stat blocks print modifiers and never a score.
 */
export function formatAbility(
  score: number,
  style: 'score' | 'modifier',
  bonus = 0,
): string {
  if (style === 'modifier') {
    return formatModifier(abilityModifier(score) + bonus);
  }
  return formatAbilityScore(score, bonus);
}

/**
 * The score that yields this modifier — the inverse of `abilityModifier`, for
 * reading a PF2e stat block in and storing it in the shared score field.
 * Exact for every PF2e creature, because +N maps to the even score 10 + 2N.
 */
export function abilityScoreFromModifier(modifier: number): number {
  return 10 + Math.round(modifier) * 2;
}

export const ABILITY_LABELS: Record<Ability, string> = {
  str: 'STR',
  dex: 'DEX',
  con: 'CON',
  int: 'INT',
  wis: 'WIS',
  cha: 'CHA',
};

export const ABILITY_NAMES: Record<Ability, string> = {
  str: 'Strength',
  dex: 'Dexterity',
  con: 'Constitution',
  int: 'Intelligence',
  wis: 'Wisdom',
  cha: 'Charisma',
};

/** Proficiency bonus from CR (5e DMG). Overridable in the editor. */
export function proficiencyBonusFromCr(cr: string): number {
  const n = crToNumber(cr);
  if (Number.isNaN(n) || n <= 4) return 2;
  if (n <= 8) return 3;
  if (n <= 12) return 4;
  if (n <= 16) return 5;
  if (n <= 20) return 6;
  if (n <= 24) return 7;
  if (n <= 28) return 8;
  return 9;
}

export function crToNumber(cr: string): number {
  const t = cr.trim();
  if (t === '1/8') return 0.125;
  if (t === '1/4') return 0.25;
  if (t === '1/2') return 0.5;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
}

export function hpAvgFromHitDice(hitDice: string): number | null {
  try {
    return Math.floor(averageOf(hitDice));
  } catch {
    return null;
  }
}

/**
 * Rough CR/level estimate from defensive stats — NOT a rules calculation.
 * Labelled as an estimate everywhere it is shown.
 */
export function estimateChallenge(block: Pick<StatBlock, 'hpAvg' | 'ac' | 'cr' | 'pf2e'>): {
  label: string;
  value: string;
  note: string;
} {
  const hp = Math.max(1, block.hpAvg || 1);
  const ac = Math.max(5, block.ac || 10);
  // Crude defensive band used only as a glanceable hint while editing.
  const defensive = Math.round((hp / 15 + (ac - 10) * 0.35) * 2) / 2;
  const clamped = Math.max(0, Math.min(30, defensive));
  const asCr =
    clamped < 0.125
      ? '0'
      : clamped < 0.25
        ? '1/8'
        : clamped < 0.5
          ? '1/4'
          : clamped < 1
            ? '1/2'
            : String(Math.round(clamped));

  if (block.pf2e?.level != null) {
    const lvl = Math.max(-1, Math.min(25, Math.round(clamped)));
    return {
      label: 'Level estimate',
      value: String(lvl),
      note: 'Estimate from HP/AC only — not a calculation. Override Level manually.',
    };
  }

  return {
    label: 'CR estimate',
    value: asCr,
    note: 'Estimate from HP/AC only — not a calculation. Override CR manually.',
  };
}

export function blankStatBlock(
  system: System,
  opts?: { campaignId?: string },
): StatBlock {
  const now = Date.now();
  const name = 'New creature';
  return {
    id: newHomebrewId(),
    system,
    origin: 'homebrew',
    campaignId: opts?.campaignId,
    slug: slugifyName(name),
    name,
    size: system === 'pf2e' ? 'Medium' : 'Medium',
    type: system === 'pf2e' ? 'humanoid' : 'humanoid',
    alignment: system === 'pf2e' ? '' : 'unaligned',
    ac: 10,
    hpAvg: 1,
    hitDice: '1d8',
    speed: { walk: 30 },
    abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    saves: {},
    skills: {},
    senses: '',
    languages: '',
    cr: system === 'pf2e' ? '0' : '0',
    traits: [],
    actions: [],
    bonusActions: [],
    reactions: [],
    legendaryActions: [],
    source: 'Homebrew',
    createdAt: now,
    updatedAt: now,
    pf2e:
      system === 'pf2e'
        ? {
            level: 0,
            perception: 0,
            fortitude: 0,
            reflex: 0,
            will: 0,
            traits: [],
            actionCosts: {},
          }
        : undefined,
  };
}

export function draftFromImport(
  parsed: StatBlock,
  opts: { system: System; campaignId?: string; unparsed?: string[] },
): StatBlock {
  return {
    ...parsed,
    id: newHomebrewId(),
    system: opts.system,
    origin: 'homebrew',
    campaignId: opts.campaignId,
    source: 'Homebrew',
    createdAt: Date.now(),
    updatedAt: Date.now(),
    pf2e:
      opts.system === 'pf2e'
        ? parsed.pf2e ?? {
            level: Number(parsed.cr) || 0,
            perception: 0,
            fortitude: 0,
            reflex: 0,
            will: 0,
            traits: [],
            actionCosts: {},
          }
        : undefined,
  };
}

export function exportCreatureJson(creature: StatBlock): string {
  return `${JSON.stringify(creature, null, 2)}\n`;
}

/** Copy shown next to export actions — homebrew loss is unacceptable. */
export const HOMEBREW_EXPORT_WARNING =
  'Homebrew is user-authored content and is included in creature, campaign, and full-app exports. Losing it is unacceptable — download a copy before clearing browser data.';

export function abilityKeys(): Ability[] {
  return ['str', 'dex', 'con', 'int', 'wis', 'cha'];
}

/** Whether this creature has a legendary block worth counting at all. */
export function hasLegendaryActions(
  block: Pick<StatBlock, 'legendaryActions' | 'legendaryDesc'>,
): boolean {
  return block.legendaryActions.length > 0 || !!block.legendaryDesc;
}

/**
 * Legendary actions per round: what the DM set, else what the prose says.
 *
 * The prose parser only recognises the book's own phrasing and answers 3 to
 * everything else, so a creature written by hand — or printed with a count
 * in a sentence shaped differently — quietly ran on three. An explicit
 * number outranks it, and 0 is a real answer, not a missing one.
 */
export function legendaryCountOf(
  block: Pick<
    StatBlock,
    'legendaryActions' | 'legendaryDesc' | 'legendaryActionsPerRound'
  >,
): number {
  if (block.legendaryActionsPerRound != null) {
    return Math.max(0, Math.floor(block.legendaryActionsPerRound));
  }
  if (!hasLegendaryActions(block)) return 0;
  return parseLegendaryCount(block.legendaryDesc ?? '');
}

/**
 * How often an action may be used: what the DM set, else what its name says.
 *
 * `parseLimitedUses` reads the bracket the book puts in the name. An action
 * that states its limit in prose instead comes back null, gets no pool, and
 * shows no pip — a recharge the DM meant to track just is not tracked, and
 * nothing says so. An explicit entry outranks the name, and an explicit max of
 * 0 means genuinely unlimited.
 */
export function limitedUseOf(
  entry: Pick<Entry, 'name' | 'desc' | 'limitedUse'>,
): { name: string; max: number; recharge?: string } | null {
  const set = entry.limitedUse;
  if (set) {
    const max = Math.floor(set.max);
    if (!(max > 0)) return null;
    return {
      name: entry.name,
      max,
      ...(set.recharge?.trim() ? { recharge: set.recharge.trim() } : {}),
    };
  }
  const parsed = parseLimitedUses(`${entry.name}. ${entry.desc}`);
  if (!parsed) return null;
  return {
    name: parsed.name ?? entry.name,
    max: parsed.max,
    ...(parsed.recharge ? { recharge: parsed.recharge } : {}),
  };
}

/** The count off a trait worded "Legendary Resistance (3/Day)", else 0. */
export function parsedLegendaryResistance(block: Pick<StatBlock, 'traits'>): number {
  for (const t of block.traits) {
    const parsed = parseLimitedUses(`${t.name}. ${t.desc}`);
    if (parsed?.name === LEGENDARY_RESISTANCE) return parsed.max;
  }
  return 0;
}

/**
 * Legendary Resistance uses per day: what the DM set, else what the trait says.
 *
 * The trait parser wants the book's exact bracket, so a creature whose trait
 * spells the number out in a sentence comes back 0 — and 0 here does not look
 * like a parse failure, it looks like a creature that simply has none. The pip
 * never appears and nobody is told why. An explicit number outranks it, and an
 * explicit 0 is a real answer: a creature that genuinely has no resistance.
 */
export function legendaryResistanceCountOf(
  block: Pick<StatBlock, 'traits' | 'legendaryResistancePerDay'>,
): number {
  if (block.legendaryResistancePerDay != null) {
    return Math.max(0, Math.floor(block.legendaryResistancePerDay));
  }
  return parsedLegendaryResistance(block);
}
