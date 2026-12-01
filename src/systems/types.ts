import type { Combatant, System } from '../types';
import type { CurrencyModel } from '../lib/currency';

export type TurnStructure = 'legendary' | 'three-action';
export type DownedModel = 'death-saves' | 'dying-wounded';

export type ResourceModel =
  | {
      kind: 'slots-legendary';
      spellSlots: true;
      legendaryActions: true;
      legendaryResistance: true;
    }
  | {
      kind: 'focus-hero';
      focusPoints: true;
      heroPoints: true;
      threeActions: true;
      multipleAttackPenalty: true;
    };

export interface ConditionDef {
  id: string;
  name: string;
  /** Valued conditions (Frightened 2, Clumsy 1, …). */
  valued: boolean;
  /** When the value decreases by 1 (removed at 0). */
  ticksDown: 'turn-end' | 'round-end' | null;
  description?: string;
}

export interface SpellSyncHookProgress {
  fetched: number;
  total?: number;
  message?: string;
}

export interface SpellSource {
  id: string;
  label: string;
  /** 5e-bits SRD / Archives of Nethys full catalog sync. */
  syncEnabled: boolean;
  syncDisabledReason?: string;
  sync?(
    onProgress?: (p: SpellSyncHookProgress) => void,
  ): Promise<{ count: number; retired: number }>;
}

export interface BestiarySyncHookProgress {
  fetched: number;
  total?: number;
  message?: string;
}

export interface BestiarySource {
  id: string;
  label: string;
  /** Open5e (5e) or Archives of Nethys Monster Core (PF2e). */
  syncEnabled: boolean;
  syncDisabledReason?: string;
  sync?(
    onProgress?: (p: BestiarySyncHookProgress) => void,
  ): Promise<{ count: number; retired: number }>;
}

/** Shared difficulty shape — threshold keys differ per system. */
export interface Difficulty {
  rawXp: number;
  adjustedXp: number;
  thresholds: Record<string, number>;
  tier: string;
}

export interface BudgetMonster {
  cr?: string;
  level?: number;
  xp?: number;
}

export interface BudgetPartyMember {
  level: number;
}

/** Which creature-editor fields to render — consumers read this, never branch on System. */
/**
 * How a creature's abilities are written down.
 *
 * 5e prints a score with the modifier in brackets — `18 (+4)`. A PF2e stat
 * block has no scores at all: a creature is `Str +4`, and showing it a score
 * is inventing a number the book never printed. Storage keeps a score either
 * way (see `StatBlock.abilities`); this decides what the DM reads and types.
 */
export type AbilityStyle = 'score' | 'modifier';

export type StatBlockFormModel =
  | {
      kind: 'dnd5e';
      challengeLabel: 'Challenge rating';
      showLegendaryBlock: true;
      showLegendaryResistance: true;
      showPf2eBlock: false;
      abilityStyle: 'score';
    }
  | {
      kind: 'pf2e';
      challengeLabel: 'Level';
      showLegendaryBlock: false;
      showLegendaryResistance: false;
      showPf2eBlock: true;
      abilityStyle: 'modifier';
    };

export interface SystemAdapter {
  id: System;
  label: string;
  bestiary: BestiarySource;
  spells: SpellSource;
  turnStructure: TurnStructure;
  resources: ResourceModel;
  downedModel: DownedModel;
  conditionSet: ConditionDef[];
  /**
   * The coin ladder prices are written in. 5e mints electrum and Pathfinder
   * does not, and that is the whole of the difference — but it is a real one,
   * and a shop panel that hard-coded five coins would offer a PF2e DM a coin
   * their world has never heard of.
   */
  currency: CurrencyModel;
  statBlockForm: StatBlockFormModel;
  /**
   * 5e: rolls d20 + dex mod.
   * PF2e: returns perception (from combatant / stat block); does not roll.
   */
  initiative(c: Combatant): number;
  /** False when initiative is a static score, so group rolls do not apply. */
  initiativeIsRolled: boolean;
  encounterBudget(monsters: BudgetMonster[], party: BudgetPartyMember[]): Difficulty;
  /** Reset turn-scoped resources when this combatant's turn begins. */
  onTurnStart(c: Combatant): Combatant;
  /** Tick valued conditions that reduce at end of this combatant's turn. */
  onTurnEnd(c: Combatant): { combatant: Combatant; expired: string[] };
  /** Strip system-specific live resources when changing campaign system. */
  clearCombatantResources(c: Combatant): Combatant;
}
