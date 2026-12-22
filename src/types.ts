import { newId } from './lib/uuid';

export type Ability = 'str' | 'dex' | 'con' | 'int' | 'wis' | 'cha';
export type System = 'dnd5e' | 'pf2e';

/**
 * One rolled damage clause. `expr` is dice (`2d6+3`) or a flat number (`8`);
 * `type` is a damage type, or empty for untyped.
 */
export interface DamagePart {
  expr: string;
  type: string;
}

export interface Entry {
  name: string;
  desc: string;
  /**
   * Primary hit damage for the action — same shape for 5e and PF2e.
   */
  damage?: DamagePart;
  /**
   * Riders rolled alongside the primary die on the same hit — “plus 1d6 fire”.
   * Each part rolls on its own and lands with its own type, so resistances
   * and immunities are read per part.
   */
  extraDamage?: DamagePart[];
  /**
   * How often this action can be used, when the name does not say.
   *
   * The pool is otherwise read out of the name — "Fire Breath (Recharge 5-6)",
   * "Frightful Presence (1/Day)". An action that states the same rule in its
   * description instead gets no pool and no pip, and there is nothing on
   * screen to show that tracking was silently skipped. Set here, this wins.
   *
   * `max: 0` is a real answer — an action with no limit at all, said out loud
   * so a name that merely looks limited cannot put the pool back.
   */
  limitedUse?: { max: number; recharge?: string };
  /**
   * Special conditions to use the ability (PF2e Requirements, 5e triggers,
   * “only while bloodied”, etc.). Empty/undefined = none.
   */
  requirements?: string;
  /**
   * How long the activity takes or lasts (“1 minute”, “until end of turn”).
   * Empty/undefined = instantaneous / not timed.
   */
  duration?: string;
  /** Attack bonus printed on the action (+7 to hit). Spell DC lives on spellcasting. */
  attackBonus?: number;
}

export interface ActiveCondition {
  name: string;
  /** For valued PF2e conditions (Frightened 2, Clumsy 1, …). */
  value?: number;
  endsOnRound?: number;
  endsOnCombatantId?: string;
  saveEnds?: { dc: number; ability: Ability };
}

export interface LimitedUse {
  name: string;
  max: number;
  used: number;
  recharge?: string;
}

export interface LevelEntry {
  level: number;
  date: number;
  acBefore: number;
  acAfter: number;
  maxHpBefore: number;
  maxHpAfter: number;
  note?: string;
}

export interface Tracker {
  id: string;
  name: string;
  kind: 'counter' | 'clock';
  value: number;
  max?: number;
  scope: 'encounter' | 'campaign';
  autoTick?: 'round-start' | 'round-end' | null;
  color?: string;
}

export interface StatBlock {
  id: string;
  system: System;
  origin: 'synced' | 'bundled' | 'homebrew';
  campaignId?: string;
  slug: string;
  name: string;
  size: string;
  type: string;
  alignment: string;
  ac: number;
  acDesc?: string;
  hpAvg: number;
  hitDice: string;
  speed: Record<string, number | string>;
  abilities: Record<Ability, number>;
  /**
   * Manual modifier overlay (Bless-style +1, a shield, etc.). Does not change
   * the printed ability score — combat math adds this to the derived modifier.
   */
  abilityBonuses?: Partial<Record<Ability, number>>;
  /**
   * The save bonus as the sheet prints it — a total, not a proficiency waiting
   * to be added to the ability modifier. An absent key means the sheet printed
   * no save for it, and the roll falls back to the ability modifier.
   *
   * PF2e keeps the same three numbers here under `con` / `dex` / `wis`,
   * mirrored from Fortitude / Reflex / Will on import, so one store serves
   * both systems.
   */
  saves: Partial<Record<Ability, number>>;
  /**
   * Flat bonus on the initiative roll, over and above the Dex modifier. Alert,
   * a homebrew "+5 to initiative" rider — the book prints those in prose, and
   * nothing else here reads prose.
   */
  initiativeBonus?: number;
  skills: Record<string, number>;
  vulnerabilities?: string;
  resistances?: string;
  immunities?: string;
  conditionImmunities?: string;
  senses: string;
  languages: string;
  cr: string;
  traits: Entry[];
  actions: Entry[];
  bonusActions: Entry[];
  reactions: Entry[];
  legendaryDesc?: string;
  /**
   * How many legendary actions this creature spends per round.
   *
   * The count is otherwise read out of `legendaryDesc` prose, which works
   * for a book creature and silently falls back to 3 for everyone else —
   * a homebrew lieutenant meant to take one was handed three, and the sheet
   * gave no sign of it. Set here, this wins over the prose.
   */
  legendaryActionsPerRound?: number;
  /**
   * How many times a day this creature can refuse a failed save.
   *
   * Otherwise read off a trait worded exactly "Legendary Resistance (3/Day)".
   * A trait that says the same thing in other words matches nothing and the
   * count comes out 0, which does not read as an error — the pip simply never
   * appears and the resistance is quietly gone. Set here, this wins.
   */
  legendaryResistancePerDay?: number;
  legendaryActions: Entry[];
  /**
   * Catalog spells attached to this creature. Listed on the sheet and opened
   * from the library — ids point at the spells Dexie table.
   */
  spellRefs?: StatBlockSpellRef[];
  /**
   * Spellcasting header on the Spells section. Ability drives the auto DC and
   * attack bonus; saveDc / attackBonus override the formula when set.
   */
  spellcasting?: {
    ability: Ability;
    saveDc?: number;
    attackBonus?: number;
  };
  source: string;
  /**
   * Portrait / token art, as an id into the portrait store (Dexie blobs).
   * Survives sync for bundled/synced creatures when preserved on write.
   */
  portraitId?: string;
  /**
   * Legacy inline portrait as a base64 data URL. Read-only now: kept so
   * records saved before the portrait store still render, and cleared by the
   * migration in `lib/portrait-migrate.ts`. Never write it.
   * @deprecated Use `portraitId`.
   */
  portraitDataUrl?: string;
  pf2e?: {
    level: number;
    perception: number;
    fortitude: number;
    reflex: number;
    will: number;
    traits: string[];
    actionCosts: Record<string, 1 | 2 | 3 | 'reaction' | 'free'>;
  };
  createdAt?: number;
  updatedAt?: number;
  derivedFromId?: string;
  retired?: boolean;
}

export interface Combatant {
  id: string;
  name: string;
  kind: 'pc' | 'npc' | 'lair';
  groupKey?: string;
  sourceNpcId?: string;
  /** Links a PC combatant back to the campaign party roster for live write-back. */
  sourcePartyMemberId?: string;
  /** Sheet class, carried for identity colouring. Never used for game math. */
  charClass?: string;
  initiative: number | null;
  dex: number;
  /**
   * Hoisted off the stat block when the combatant is built, so a shell with no
   * stat block can carry one too and a mid-fight tweak does not have to reach
   * through `statBlock` to be felt.
   */
  initiativeBonus?: number;
  ac: number;
  hp: number;
  maxHp: number;
  tempHp: number;
  conditions: ActiveCondition[];
  concentrating: boolean;
  reactionUsed: boolean;
  deathSaves: { successes: number; failures: number };
  spellSlots: Record<number, { max: number; used: number }>;
  legendaryActions: { max: number; used: number };
  legendaryResistance: { max: number; used: number };
  limitedUses: LimitedUse[];
  statBlock?: StatBlock;
  notes: string;
  hidden: boolean;
  /**
   * Knocked out, not killed — dropped to 0 by non-lethal damage.
   *
   * Stable by definition: an unconscious PC rolls no death saves, and an
   * unconscious enemy is captured rather than dead. A later lethal blow
   * clears it, and so does any healing that puts them back above 0.
   */
  unconscious?: boolean;
  // --- PF2e (present when campaign.system === 'pf2e'; cleared on system change) ---
  /** Three-action economy: remaining actions this turn (0–3). */
  actionsRemaining?: number;
  /** Multiple attack penalty: 0, then -5, then -10 (agile -4/-8). */
  mapPenalty?: number;
  dying?: number;
  wounded?: number;
  focusPoints?: { current: number; max: number };
  /** PF2e hero points — PCs only. */
  heroPoints?: number;
  /** Informational Perception score/modifier. Not tied to initiative. */
  perception?: number;
}

export interface PartyMember {
  id: string;
  campaignId: string;
  name: string;
  playerName: string;
  class: string;
  ancestry: string;
  level: number;
  ac: number;
  maxHp: number;
  dex: number;
  passivePerception: number;
  passiveInvestigation: number;
  spellSlots: Record<number, { max: number; used: number }>;
  currentHp: number;
  tempHp: number;
  levelLog: LevelEntry[];
  notes: string;
  importedFrom?: 'ddb-json' | 'pathbuilder' | 'manual';
  /**
   * Sitting this one out — the player is away, or the character is elsewhere.
   * The sheet stays on the roster with its live HP; the tracker just never
   * seats them, and they are out of the encounter budget. Absent = at the table.
   */
  benched?: boolean;
  /** PF2e focus points (per character). */
  focusPoints?: { current: number; max: number };
  /**
   * PF2e hero points for this player (0–5, from a 1d4+1 award). Session start is 1.
   * Not a party pool — each PC tracks their own.
   */
  heroPoints?: number;
  /** Character portrait, as an id into the portrait store. */
  portraitId?: string;
  /**
   * Legacy inline portrait as a base64 data URL. Read-only now: kept so
   * records saved before the portrait store still render, and cleared by the
   * migration in `lib/portrait-migrate.ts`. Never write it.
   * @deprecated Use `portraitId`.
   */
  portraitDataUrl?: string;
}

export interface NpcRecord {
  id: string;
  name: string;
  kind: 'statted' | 'character';
  statBlock?: StatBlock;
  persistentHp?: { current: number; max: number };
  role?: string;
  faction?: string;
  location?: string;
  voice?: string;
  wants?: string;
  secret?: string;
  relationships?: { partyMemberId: string; note: string }[];
  tags: string[];
  lastSeenSession?: number;
  notes: string;
  /** NPC portrait, as an id into the portrait store. */
  portraitId?: string;
  /**
   * Legacy inline portrait as a base64 data URL. Read-only now: kept so
   * records saved before the portrait store still render, and cleared by the
   * migration in `lib/portrait-migrate.ts`. Never write it.
   * @deprecated Use `portraitId`.
   */
  portraitDataUrl?: string;
  writeBackHp?: boolean;
}

/**
 * A shop the party can walk into. Lives on the campaign, so it travels with
 * an export and syncs with everything else the account owns.
 */
export interface Vendor {
  id: string;
  campaignId: string;
  name: string;
  /** Blacksmith, apothecary, fence — free text; a label, not a rule. */
  trade: string;
  location: string;
  /** The shopkeeper, as an id into the campaign NPC roster. */
  npcId?: string;
  /**
   * Haggling, as a multiplier on every shelf price. 1 is as written, 1.2 a
   * caravan markup, 0.9 the discount for the party that saved the town. The
   * shelf price stays as entered; this is applied at the till, and the price
   * actually charged is what lands in the ledger.
   */
  priceModifier: number;
  /**
   * What this vendor pays for what the party sells, as a fraction of the
   * asking price. 0.5 is the usual half.
   */
  buybackRate: number;
  stock: VendorItem[];
  notes: string;
  createdAt: number;
}

export interface VendorItem {
  id: string;
  name: string;
  /** Shelf price for one, in copper. The modifier is applied at the till. */
  priceCp: number;
  /**
   * How many are on the shelf. `null` is an unlimited supply — rope and
   * rations do not run out, and a counter ticking down to 0 would claim
   * they had.
   */
  quantity: number | null;
  /** Grouping on the shelf (weapons, potions…). Empty = ungrouped. */
  category: string;
  notes: string;
}

/**
 * One line of the party's trade. Campaign-wide and append-only, newest last:
 * it answers "how much have we spent in this town?", which no single shop can.
 */
export interface LedgerEntry {
  id: string;
  at: number;
  sessionNumber: number;
  /** 'buy' — the party paid. 'sell' — the party was paid. */
  kind: 'buy' | 'sell';
  vendorId: string;
  /** Snapshot, so the line still reads right after the shop is deleted. */
  vendorName: string;
  /** Points back at the shelf row while there is still one to restock. */
  itemId?: string;
  itemName: string;
  quantity: number;
  /** What changed hands in total, in copper. Always positive. */
  totalCp: number;
  /** Party member id, or undefined when the whole party footed it. */
  buyerId?: string;
  buyerName: string;
  note: string;
}

export interface Campaign {
  id: string;
  name: string;
  system: System;
  party: PartyMember[];
  npcs: NpcRecord[];
  trackers: Tracker[];
  notes: string;
  lastOpened: number;
  /**
   * Put away, not deleted: kept whole (party, notes, ledger) but left out of
   * the campaign switcher. Optional for campaigns saved before archiving.
   */
  archived?: boolean;
  sessionNumber?: number;
  /**
   * Per-session DM notetaker entries. Survives end-session; filter by
   * sessionNumber when reviewing. Separate from freeform `notes` (campaign bible).
   * Optional for older persisted campaigns — treat missing as [].
   */
  sessionNotes?: SessionNote[];
  /**
   * Shops and merchants the party trades with. Optional for campaigns saved
   * before shops existed — treat missing as [].
   */
  vendors?: Vendor[];
  /**
   * Every purchase and sale, newest last. Survives end-session: this is the
   * campaign's spend history, not this evening's.
   */
  ledger?: LedgerEntry[];
  /** @deprecated Party-wide pool. Hero points live on each PartyMember. */
  heroPoints?: number;
}

export interface SessionNote {
  id: string;
  sessionNumber: number;
  title: string;
  body: string;
  createdAt: number;
  updatedAt: number;
  pinned?: boolean;
}

/** Planned drop for an encounter pack — awarded once it is on the live fight. */
export type LootKind = 'treasure' | 'item' | 'other';

export interface EncounterLootLine {
  id: string;
  text: string;
  kind: LootKind;
  /** Boss / landmark drop — surfaces first in the award UI. */
  boss?: boolean;
  /** Live-fight only: already handed to the party. */
  awarded?: boolean;
}

export interface SavedEncounter {
  id: string;
  name: string;
  system: System;
  campaignTags: string[];
  entries: {
    creatureId: string;
    nameSnapshot: string;
    quantity: number;
    hpOverride?: number;
    nameOverride?: string;
  }[];
  npcIds: string[];
  trackerPresets: Omit<Tracker, 'id'>[];
  /** Gold, magic items, keys — reminder after the fight. */
  loot: EncounterLootLine[];
  notes: string;
  createdAt: number;
  lastRunAt?: number;
  timesRun: number;
}

export interface LogEntry {
  id: string;
  at: number;
  message: string;
  kind?: 'damage' | 'heal' | 'turn' | 'condition' | 'system' | 'info';
}

export interface CombatState {
  round: number;
  turnIndex: number;
  started: boolean;
  combatants: Combatant[];
  /** Loot carried in from the loaded encounter pack. */
  loot: EncounterLootLine[];
  /** Display name of the pack that seeded loot (if any). */
  sourceEncounterName?: string;
}

export type HpRollMode = 'average' | 'rolled';
export type InitiativeMode = 'group' | 'each' | 'blank';

export type UiDensity = 'comfortable' | 'compact';

/** Day = warm parchment. Night = moonlit glade — same earthy flora, darker canopy. */
export type UiTheme = 'day' | 'night';

export interface Settings {
  hpRollMode: HpRollMode;
  initiativeMode: InitiativeMode;
  /** Banded HP labels on the shared screen / spectator view. */
  hideHpByDefault: boolean;
  /**
   * Table-facing view: hides roster, enlarges combatant names,
   * and mutes damage inputs. Implies hideHpByDefault while on.
   */
  sharedScreen: boolean;
  density: UiDensity;
  theme: UiTheme;
  /**
   * First-run wizard finished or skipped. When false and there are no
   * campaigns, App opens the wizard automatically.
   */
  onboardingComplete: boolean;
}

export interface UndoSnapshot {
  combatantId: string;
  name: string;
  hp: number;
  tempHp: number;
  deathSaves: { successes: number; failures: number };
  /** Restored with the HP, so undoing a knockout un-knocks them out. */
  unconscious?: boolean;
  /** Restored too: a lethal hit drops concentration, and undo should bring it back. */
  concentrating?: boolean;
  /** PF2e Dying / Wounded, restored so undoing a drop to 0 undoes Dying too. */
  dying?: number;
  wounded?: number;
  kind: 'damage' | 'heal' | 'temp';
}

/** How many HP mutations we keep for Ctrl+Z. */
export const UNDO_STACK_LIMIT = 20;

export interface ConcentrationPrompt {
  combatantId: string;
  name: string;
  dc: number;
  damage: number;
}

export interface StatBlockSpellRef {
  id: string;
  name: string;
  /** 0 = cantrip. Copied from the catalog at attach time for grouping. */
  level: number;
  /** PF2e action cost, copied from the catalog at attach time. */
  actions?: 1 | 2 | 3 | 'reaction' | 'free';
  /** Primary damage, copied from the catalog at attach time when the spell deals any. */
  damage?: {
    expr: string;
    type: string;
  };
}

export interface Spell {
  id: string;
  system: System;
  origin: 'synced' | 'bundled' | 'homebrew';
  campaignId?: string;
  slug: string;
  name: string;
  /** 0 = cantrip (5e) or cantrip-rank (PF2e). */
  level: number;
  /** 5e school, or PF2e school trait (evocation, …). */
  school: string;
  castingTime: string;
  range: string;
  components: string;
  duration: string;
  concentration?: boolean;
  ritual?: boolean;
  /** 5e class lists, or PF2e traditions. */
  classes: string[];
  desc: string;
  higherLevel?: string;
  source: string;
  pf2e?: {
    traditions: string[];
    traits: string[];
    actions: 1 | 2 | 3 | 'reaction' | 'free';
    heighten?: string;
    damage?: {
      expr: string;
      type: string;
    };
  };
  createdAt: number;
  updatedAt: number;
  retired?: boolean;
}

export function emptyCombatState(): CombatState {
  return {
    round: 1,
    turnIndex: 0,
    started: false,
    combatants: [],
    loot: [],
    sourceEncounterName: undefined,
  };
}

export function emptySpellSlots(): Record<number, { max: number; used: number }> {
  const slots: Record<number, { max: number; used: number }> = {};
  for (let i = 1; i <= 9; i++) {
    slots[i] = { max: 0, used: 0 };
  }
  return slots;
}

export function createCombatant(partial: Partial<Combatant> & Pick<Combatant, 'name' | 'kind'>): Combatant {
  return {
    id: newId(),
    initiative: null,
    dex: 10,
    ac: 10,
    hp: 1,
    maxHp: 1,
    tempHp: 0,
    conditions: [],
    concentrating: false,
    reactionUsed: false,
    deathSaves: { successes: 0, failures: 0 },
    spellSlots: emptySpellSlots(),
    legendaryActions: { max: 0, used: 0 },
    legendaryResistance: { max: 0, used: 0 },
    limitedUses: [],
    notes: '',
    hidden: false,
    ...partial,
  };
}
