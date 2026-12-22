import { create } from 'zustand';
import {
  createJSONStorage,
  persist,
  type PersistStorage,
  type StorageValue,
} from 'zustand/middleware';
import { registerSaveFlush } from './lib/save-flush';
import {
  applyResistance,
  concentrationDC,
  fillMissingInitiatives,
  foldLegendaryResistance,
  resistanceTier,
  flatTraitAmount,
  resolveDeathSave,
  rollAbilitySave,
  abilityModFromCombatant,
} from './lib/combat';
import { applyInitiativeMap } from './lib/initiative-prompt';
import {
  applyDamage as applyDamagePure,
  applyHealing as applyHealingPure,
  isPf2eDead,
  pf2eDeathThreshold,
  resolveRecoveryCheck,
  revive as revivePure,
  setTempHp as setTempHpPure,
} from './lib/damage';
import { rollExpression } from './lib/dice';
import {
  advanceCombatTurn,
  beginCombat,
  removeFromCombat,
} from './lib/turn';
import {
  initiativeForSlot,
  initiativeInsertIndex,
  moveInOrder,
  seatArrivals,
} from './lib/turn-order';
import { getSystemAdapter } from './systems';
import type {
  ActiveCondition,
  Campaign,
  Combatant,
  CombatState,
  ConcentrationPrompt,
  LedgerEntry,
  LogEntry,
  NpcRecord,
  PartyMember,
  SavedEncounter,
  Settings,
  SessionNote,
  System,
  Tracker,
  UndoSnapshot,
  Vendor,
} from './types';
import { createCombatant, emptyCombatState, UNDO_STACK_LIMIT } from './types';
import { applyNpcHpWriteBack, npcFromStatBlock } from './lib/npc';
import {
  activeParty,
  adjustPartyLiveHp,
  applyLevelUp,
  applyLivePatch,
  applyPartyLiveWriteBack,
  applySheetPatch,
  benchPartyMember,
  blankPartyMember,
  clampHeroPoints,
  combatantLinkedToParty,
  HERO_POINT_SESSION_START,
  isBenched,
  isPartyMemberInCombat,
  longRestCombatant,
  longRestPartyMember,
  partyMembersNotInCombat,
  partyMemberToCombatant,
  resetHeroPointsForSession,
  applyPartySheetToCombatant,
  ensurePartyCombatants,
  restPartyForNextFight,
  shortRestCombatant,
  unbenchPartyMember,
  type LevelUpInput,
  type PartyLivePatch,
  type PartySheetPatch,
} from './lib/party';
import {
  retainCampaignTrackers,
  tickTrackers,
} from './lib/trackers';
import { buildCombatantsFromStatBlock, getCreatureById } from './lib/bestiary';
import {
  activateLootForCombat,
  appendLootToSessionNotes,
  formatLootAwardLog,
  lootForLibrary,
  lootLogKind,
  markAllLootAwarded,
  markLootAwarded,
  pendingLoot,
  stripAwardedLoot,
} from './lib/loot';
import { encounterFromCombat } from './lib/encounter-library';
import {
  buyFromVendor as buyFromVendorPure,
  findVendor,
  formatTradeLog,
  reverseStock,
  sellToVendor as sellToVendorPure,
  type BuyRequest,
  type SellRequest,
} from './lib/vendors';
import { formatCoins } from './lib/currency';
import { requestCloudFlush } from './lib/cloud/dirty';
import { schedulePortraitGc } from './lib/portrait-gc';
import {
  exportCampaignPayload,
  parseCampaignImport,
} from './lib/campaign-io';

/**
 * First-run theme follows the room, not a hard-coded preference. The app is
 * "built for dim light, one hand free, mid-sentence at the table", and the old
 * default was a cream #f7f3ea page — which costs the DM their dark adaptation
 * every time they glance down, and the players' too if a lid faces them. The
 * day theme is still the better one for prep in daylight, which is an argument
 * for an easy toggle rather than for defaulting bright at the table.
 *
 * `index.html` runs the same decision inline before first paint, so a night
 * user no longer gets a full-brightness flash on load.
 */
function preferredTheme(): Settings['theme'] {
  if (typeof window === 'undefined' || !window.matchMedia) return 'night';
  return window.matchMedia('(prefers-color-scheme: light)').matches
    ? 'day'
    : 'night';
}

const defaultSettings: Settings = {
  hpRollMode: 'average',
  initiativeMode: 'group',
  hideHpByDefault: false,
  sharedScreen: false,
  density: 'comfortable',
  theme: preferredTheme(),
  onboardingComplete: false,
};

/** What Ctrl+Z needs to put a combatant back the way it was before an HP change. */
function undoSnapshotOf(target: Combatant, kind: UndoSnapshot['kind']): UndoSnapshot {
  return {
    combatantId: target.id,
    name: target.name,
    hp: target.hp,
    tempHp: target.tempHp,
    deathSaves: { ...target.deathSaves },
    unconscious: target.unconscious,
    concentrating: target.concentrating,
    ...(target.dying != null ? { dying: target.dying } : {}),
    ...(target.wounded != null ? { wounded: target.wounded } : {}),
    kind,
  };
}

function pushUndo(stack: UndoSnapshot[], snap: UndoSnapshot): UndoSnapshot[] {
  return [...stack, snap].slice(-UNDO_STACK_LIMIT);
}

function sortCombatants(combatants: Combatant[]): Combatant[] {
  return [...combatants].sort((a, b) => {
    const ai = a.initiative ?? -Infinity;
    const bi = b.initiative ?? -Infinity;
    if (bi !== ai) return bi - ai;
    // Lair actions lose initiative ties (they act on 20, after anyone tied).
    const al = a.kind === 'lair';
    const bl = b.kind === 'lair';
    if (al !== bl) return al ? 1 : -1;
    const ad = abilityModFromCombatant(a, 'dex');
    const bd = abilityModFromCombatant(b, 'dex');
    if (bd !== ad) return bd - ad;
    if (a.kind === 'pc' && b.kind !== 'pc') return -1;
    if (b.kind === 'pc' && a.kind !== 'pc') return 1;
    return a.name.localeCompare(b.name);
  });
}

function hydrateNewPartyCombatant(c: Combatant, system: System): Combatant {
  const adapter = getSystemAdapter(system);
  if (adapter.turnStructure !== 'three-action') return c;
  return {
    ...c,
    actionsRemaining: c.actionsRemaining ?? 3,
    mapPenalty: c.mapPenalty ?? 0,
  };
}

function applyPartyToCombatants(
  combatants: Combatant[],
  party: PartyMember[],
  system: System,
): { combatants: Combatant[]; changed: boolean } {
  const { combatants: seated, added, removed } = ensurePartyCombatants(
    combatants,
    party,
  );
  const partyById = new Map(party.map((p) => [p.id, p]));
  const addedIds = new Set(added.map((c) => c.id));
  let sheetChanged = false;
  const next = seated.map((c) => {
    const row = addedIds.has(c.id) ? hydrateNewPartyCombatant(c, system) : c;
    const member = row.sourcePartyMemberId
      ? partyById.get(row.sourcePartyMemberId)
      : undefined;
    if (!member) return row;
    const synced = applyPartySheetToCombatant(row, member);
    if (synced !== row) sheetChanged = true;
    return synced;
  });
  if (added.length === 0 && removed.length === 0 && !sheetChanged) {
    return { combatants, changed: false };
  }
  return { combatants: next, changed: true };
}

function combatKeepingParty(
  combat: CombatState,
  party: PartyMember[],
  system: System,
): CombatState {
  const rested = restPartyForNextFight(combat.combatants);
  const { combatants } = applyPartyToCombatants(rested, party, system);
  return { ...emptyCombatState(), combatants };
}

/** Pull PCs who are not already on the tape. Returns how many were added. */
function pullMissingParty(get: () => AppState): number {
  const campaign = get().getActiveCampaign();
  const missing = campaign
    ? partyMembersNotInCombat(campaign.party, get().getActiveCombat().combatants)
    : [];
  for (const m of missing) {
    get().addCombatant(partyMemberToCombatant(m));
  }
  if (missing.length > 0) {
    get().pushLog(
      `Added ${missing.length} party member${missing.length === 1 ? '' : 's'} to the encounter`,
      'system',
    );
  }
  return missing.length;
}

function patchActiveCombat(
  combatByCampaign: Record<string, CombatState>,
  campaignId: string | null,
  patch: Partial<CombatState> | ((c: CombatState) => CombatState),
): Record<string, CombatState> {
  if (!campaignId) return combatByCampaign;
  const current = combatByCampaign[campaignId] ?? emptyCombatState();
  const next = typeof patch === 'function' ? patch(current) : { ...current, ...patch };
  return { ...combatByCampaign, [campaignId]: next };
}

function stripSystemSpecificCampaign(campaign: Campaign, nextSystem: System): Campaign {
  const adapter = getSystemAdapter(nextSystem);
  return {
    ...campaign,
    system: nextSystem,
    heroPoints: undefined,
    party: campaign.party.map((p) => ({
      ...p,
      focusPoints:
        adapter.resources.kind === 'focus-hero'
          ? (p.focusPoints ?? { current: 1, max: 1 })
          : undefined,
      heroPoints:
        adapter.resources.kind === 'focus-hero'
          ? (p.heroPoints ?? 1)
          : undefined,
      spellSlots:
        adapter.resources.kind === 'slots-legendary'
          ? p.spellSlots
          : Object.fromEntries(
              Object.entries(p.spellSlots ?? {}).map(([lvl]) => [lvl, { max: 0, used: 0 }]),
            ),
    })),
  };
}

/**
 * Stable empty fallbacks. Selectors must never build a fresh object/array —
 * useSyncExternalStore compares by reference and would re-render forever.
 */
export const EMPTY_COMBAT: CombatState = Object.freeze({
  round: 1,
  turnIndex: 0,
  started: false,
  combatants: Object.freeze([]) as unknown as Combatant[],
  loot: Object.freeze([]) as unknown as CombatState['loot'],
}) as CombatState;
export const EMPTY_COMBATANTS: Combatant[] = EMPTY_COMBAT.combatants;
export const EMPTY_TRACKERS: Tracker[] = Object.freeze([]) as unknown as Tracker[];

/** Campaigns + settings persisted locally and copied to the cloud (no undo/log/toasts). */
export type PersistSlice = {
  campaigns: Campaign[];
  activeCampaignId: string | null;
  encounters: SavedEncounter[];
  combatByCampaign: Record<string, CombatState>;
  settings: Settings;
};

/**
 * Local-only sync bookkeeping. Never uploaded — a device that pulls the cloud
 * copy must not inherit another device's "has unsaved work" marker.
 */
export interface CloudMeta {
  /**
   * When the first un-pushed change landed, or null when local matches cloud.
   * Only the null -> timestamp transition writes, so this costs one extra
   * localStorage write per sync cycle, not one per keystroke.
   */
  dirtySince: number | null;
  /** `updated_at` of the cloud row as of our last successful push or pull. */
  lastSyncedAt: string | null;
}

export const EMPTY_CLOUD_META: CloudMeta = Object.freeze({
  dirtySince: null,
  lastSyncedAt: null,
}) as CloudMeta;

/**
 * True when a state transition touched anything that belongs in the cloud copy.
 * Deliberately excludes `cloudMeta` so marking the store dirty cannot re-trigger
 * itself, and excludes log / toasts / undo so narration does not cause a push.
 */
export function persistChanged(a: PersistSlice, b: PersistSlice): boolean {
  return (
    a.campaigns !== b.campaigns ||
    a.activeCampaignId !== b.activeCampaignId ||
    a.encounters !== b.encounters ||
    a.combatByCampaign !== b.combatByCampaign ||
    a.settings !== b.settings
  );
}

export function getPersistSlice(state: PersistSlice): PersistSlice {
  return {
    campaigns: state.campaigns,
    activeCampaignId: state.activeCampaignId,
    encounters: state.encounters,
    combatByCampaign: state.combatByCampaign,
    settings: state.settings,
  };
}

/**
 * localStorage is a hard ~5 MB wall and `setItem` throws when you hit it.
 * Zustand's default storage swallows that, which means autosave stops without
 * telling anyone — the exact failure this app is not allowed to have. Surface it
 * loudly instead, and only once per session so it cannot spam the table.
 */
let quotaWarned = false;

export function resetQuotaWarning(): void {
  quotaWarned = false;
}

export function isQuotaError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  return (
    err.name === 'QuotaExceededError' ||
    err.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    /quota/i.test(err.message)
  );
}

const guardedStorage = createJSONStorage(() => ({
  getItem: (key: string) => {
    try {
      return localStorage.getItem(key);
    } catch {
      // Private mode / blocked site data — run in memory rather than dying.
      return null;
    }
  },
  setItem: (key: string, value: string) => {
    try {
      localStorage.setItem(key, value);
      if (quotaWarned) {
        quotaWarned = false;
        setTimeout(() => useStore.setState({ storageBlocked: null }), 0);
      }
    } catch (err) {
      if (!quotaWarned) {
        quotaWarned = true;
        const reason = isQuotaError(err) ? 'full' : 'blocked';
        /*
         * Deferred, and deliberately not rethrown. Zustand's persist propagates
         * a storage error straight out of `setState`, so once the quota is hit
         * every single mutation throws into its caller and the app stops
         * working — a far worse failure than a stale disk copy. Keep running in
         * memory and say so, loudly and persistently, so the DM can export.
         */
        setTimeout(() => useStore.setState({ storageBlocked: reason }), 0);
      }
    }
  },
  removeItem: (key: string) => {
    try {
      localStorage.removeItem(key);
    } catch {
      /* nothing useful to do */
    }
  },
}));

/**
 * Writes are batched. Persist calls setItem on every `set` — a toast, a log
 * line, each target of an area effect — and each call serialised the whole
 * store (campaigns, combat, the 200-line log) and wrote it to disk on the
 * spot. Now the newest state waits up to SAVE_DELAY_MS and is written once;
 * a set that changed nothing persisted (toasts, focus) writes nothing at all.
 *
 * The delay is a ceiling, not a reset-on-each-change debounce, so a busy fight
 * cannot postpone the save indefinitely. Anything pending is flushed when the
 * tab hides or unloads, which is the moment a tablet browser evicts it.
 */
const SAVE_DELAY_MS = 400;
const PERSIST_KEY = 'initiative-table';
const jsonStorage = guardedStorage as PersistStorage<Record<string, unknown>>;
let pendingSave: { name: string; value: StorageValue<Record<string, unknown>> } | null =
  null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let lastSaved: Record<string, unknown> | null = null;

function sameSlice(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  return keys.every((k) => a[k] === b[k]);
}

/** Write any batched save now. Safe to call when nothing is pending. */
export function flushPersist(): void {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  const save = pendingSave;
  pendingSave = null;
  if (!save) return;
  // After a failed write the disk is stale, so never skip as "unchanged".
  if (!quotaWarned && lastSaved && sameSlice(lastSaved, save.value.state)) return;
  void jsonStorage.setItem(save.name, save.value);
  lastSaved = save.value.state;
}

/** Drop a batched save without writing it (the store is being wiped). */
export function discardPendingPersist(): void {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = null;
  pendingSave = null;
  lastSaved = null;
}

const batchedStorage: PersistStorage<Record<string, unknown>> = {
  getItem: (name) => jsonStorage.getItem(name),
  setItem: (name, value) => {
    pendingSave = { name, value };
    saveTimer ??= setTimeout(flushPersist, SAVE_DELAY_MS);
  },
  removeItem: (name) => {
    discardPendingPersist();
    return jsonStorage.removeItem(name);
  },
};

registerSaveFlush(flushPersist);

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  window.addEventListener('pagehide', flushPersist);
  window.addEventListener('beforeunload', flushPersist);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushPersist();
  });
}

/**
 * Commit a trade to the campaign: the vendor with its shelf already adjusted,
 * and the ledger line that records what changed hands. One `set` so the shelf
 * and the party's spend can never disagree about whether a sale happened.
 */
function withTrade(
  campaigns: Campaign[],
  campaignId: string,
  vendor: Vendor,
  entry: LedgerEntry,
): Campaign[] {
  return campaigns.map((c) =>
    c.id === campaignId
      ? {
          ...c,
          vendors: (c.vendors ?? []).map((v) =>
            v.id === vendor.id ? vendor : v,
          ),
          ledger: [...(c.ledger ?? []), entry],
        }
      : c,
  );
}

export function mergePersistedState(
  persisted: unknown,
  current: AppState,
): AppState {
  const p = (persisted ?? {}) as Partial<AppState> & {
    undoSnapshot?: UndoSnapshot | null;
  };
  const migratedStack =
    p.undoStack ?? (p.undoSnapshot ? [p.undoSnapshot] : current.undoStack);
  const campaigns = (p.campaigns ?? current.campaigns).map((c) => ({
    ...c,
    sessionNotes: Array.isArray(c.sessionNotes) ? c.sessionNotes : [],
    vendors: Array.isArray(c.vendors) ? c.vendors : [],
    ledger: Array.isArray(c.ledger) ? c.ledger : [],
  }));
  const encounters = (p.encounters ?? current.encounters).map((e) => ({
    ...e,
    loot: Array.isArray(e.loot) ? e.loot : [],
  }));
  const rawCombat = p.combatByCampaign ?? current.combatByCampaign;
  const combatByCampaign = Object.fromEntries(
    Object.entries(rawCombat).map(([id, c]) => [
      id,
      {
        ...emptyCombatState(),
        ...c,
        /*
         * Legendary Resistance used to be hydrated into two counters at once,
         * so a fight saved before the fix carries both. Folding on the way in
         * means a lich already on the tape stops contradicting itself, rather
         * than only the next one somebody adds.
         */
        combatants: Array.isArray(c?.combatants)
          ? c.combatants
              .filter((x): x is Combatant => x != null && typeof x === 'object')
              .map(foldLegendaryResistance)
          : [],
        loot: Array.isArray(c?.loot) ? c.loot : [],
      },
    ]),
  );
  for (const camp of campaigns) {
    const live = combatByCampaign[camp.id] ?? emptyCombatState();
    const { combatants } = applyPartyToCombatants(
      live.combatants,
      camp.party ?? [],
      camp.system,
    );
    combatByCampaign[camp.id] = {
      ...live,
      combatants: live.started
        ? combatants
        : combatants.map((x) => ({ ...x, initiative: null })),
    };
  }
  return {
    ...current,
    ...p,
    campaigns,
    encounters,
    combatByCampaign,
    settings: { ...defaultSettings, ...p.settings },
    undoStack: Array.isArray(migratedStack) ? migratedStack : [],
    cloudMeta: { ...EMPTY_CLOUD_META, ...p.cloudMeta },
    log: Array.isArray(p.log) ? p.log.slice(-200) : [],
  };
}

export interface AppState {
  campaigns: Campaign[];
  activeCampaignId: string | null;
  encounters: SavedEncounter[];
  combatByCampaign: Record<string, CombatState>;
  log: LogEntry[];
  settings: Settings;
  /** Most-recent HP mutation is at the end. Caps at UNDO_STACK_LIMIT. */
  undoStack: UndoSnapshot[];
  /**
   * Concentration checks waiting to be rolled, oldest first. A fireball over
   * three concentrating casters asks three times; the banner shows the first.
   */
  concentrationPrompts: ConcentrationPrompt[];
  /** Ephemeral — Start combat collects scores before sorting the tape. */
  initiativePromptOpen: boolean;
  toasts: { id: string; message: string; at: number }[];
  /** Local sync bookkeeping. Persisted locally, never uploaded. */
  cloudMeta: CloudMeta;
  /**
   * Non-null when localStorage is refusing writes, so the UI can say the table
   * is memory-only. 'full' = out of quota, 'blocked' = private mode / site data
   * blocked.
   */
  storageBlocked: 'full' | 'blocked' | null;

  getActiveCombat: () => CombatState;
  getActiveCampaign: () => Campaign | null;

  createCampaign: (name: string, system?: System) => string;
  updateCampaign: (id: string, patch: Partial<Omit<Campaign, 'id'>>) => void;
  /** Change system; clears system-specific combatant/party resources. */
  changeCampaignSystem: (id: string, system: System) => void;
  deleteCampaign: (id: string) => void;
  /** Archive or restore a campaign. Archiving the open one opens the next. */
  setCampaignArchived: (id: string, archived: boolean) => void;
  setActiveCampaign: (id: string | null) => void;

  upsertEncounter: (encounter: SavedEncounter) => void;
  deleteEncounter: (id: string) => void;
  /** Seat any missing PCs on the live tape without starting combat. */
  syncPartyToTape: () => void;
  /**
   * Wipe enemies, loot, and turn state. Party stays on the tracker (no HP write-back).
   */
  clearEncounter: (opts?: { silent?: boolean }) => void;
  /**
   * End session: write live HP back, increment sessionNumber, clear encounter
   * trackers and combat.
   */
  endSession: () => void;
  /** Load a library encounter into the active campaign combat (caller resolved deps). */
  loadEncounter: (
    encounter: SavedEncounter,
    opts?: {
      creatureIdMap?: Record<string, string>;
      omitCreatures?: string[];
      omitNpcs?: string[];
    },
  ) => Promise<{ ok: true } | { ok: false; error: string }>;
  saveCombatAsEncounter: (name: string, tags?: string[]) => string | null;
  importCampaignJson: (raw: string) => { ok: true; id: string } | { ok: false; error: string };
  exportActiveCampaignJson: () => string | null;

  addCombatant: (combatant: Combatant) => void;
  removeCombatant: (id: string) => void;
  updateCombatant: (id: string, patch: Partial<Combatant>) => void;
  applyDamage: (
    id: string,
    amount: number,
    opts?: { type?: string; nonLethal?: boolean },
  ) => void;
  /**
   * One hit that lands as several typed clauses ("2d6 slashing plus 1d6 fire").
   * Resistance is read per part; undo, the HP write and the concentration DC
   * are per hit, because RAW that is a single instance of damage.
   */
  applyDamageParts: (
    id: string,
    parts: { amount: number; type?: string }[],
    opts?: { nonLethal?: boolean },
  ) => void;
  applyHealing: (id: string, amount: number) => void;
  /**
   * Put someone back on their feet at `hp` (1 by default), clearing death
   * saves, the PF2e dying counter and a knockout. The deliberate way back
   * from 0 for a dropped enemy or a downed hero.
   */
  reviveCombatant: (id: string, hp?: number) => void;
  setTempHp: (id: string, amount: number) => void;
  rollDeathSave: (id: string) => void;
  /** PF2e: flat check DC 10 + Dying for a dying PC. */
  rollRecoveryCheck: (id: string) => void;
  /** PF2e: set Dying and/or Wounded directly (the row steppers). */
  setDyingWounded: (id: string, patch: { dying?: number; wounded?: number }) => void;
  addLairAction: () => void;
  addCondition: (id: string, condition: ActiveCondition) => void;
  removeCondition: (id: string, name: string) => void;
  clearConcentrationPrompt: () => void;
  rollConcentrationSave: () => void;
  dropConcentration: () => void;

  nextTurn: () => void;
  prevTurn: () => void;
  /** Pull missing PCs onto the tape, then open the initiative prompt. */
  openInitiativePrompt: () => void;
  closeInitiativePrompt: () => void;
  /**
   * Sort the tape and begin the fight. When `initiatives` is omitted, blanks
   * are filled from settings.initiativeMode (tests / programmatic start).
   */
  startCombat: (initiatives?: Record<string, number>) => void;
  /**
   * Give reinforcements their initiative mid-fight and drop them into the
   * round. Nobody already on the tape is re-rolled, re-sorted or re-asked,
   * and the current actor keeps the turn.
   */
  seatArrivals: (initiatives: Record<string, number>) => void;
  endCombat: () => void;
  sortByInitiative: () => void;
  /**
   * Hand-place a combatant at a slot in the turn order, renumbering its
   * initiative only if the printed number would otherwise read as out of order.
   */
  moveCombatant: (id: string, toIndex: number) => void;
  /** Mark one live-fight loot line awarded and pin it to session notes. */
  awardLoot: (id: string) => void;
  /** Award every pending loot line on the live fight. */
  awardAllLoot: () => void;
  /** Drop awarded loot from the live canvas. It stays in Notes. */
  clearAwardedLoot: () => void;

  shortRest: () => void;
  longRest: () => void;

  pushLog: (message: string, kind?: LogEntry['kind']) => void;
  pushToast: (message: string) => void;
  dismissToast: (id: string) => void;
  undoLast: () => void;
  updateSettings: (patch: Partial<Settings>) => void;

  addTracker: (tracker: Omit<Tracker, 'id'> & { id?: string }) => void;
  updateTracker: (id: string, patch: Partial<Tracker>) => void;
  removeTracker: (id: string) => void;

  upsertNpc: (npc: NpcRecord) => void;
  deleteNpc: (id: string) => void;
  /** Clone a bestiary/stat block into the campaign roster (defaults writeBackHp on). */
  createNpcFromStatBlock: (
    block: import('./types').StatBlock,
    name?: string,
  ) => string;
  addNpcToCombat: (npcId: string) => void;

  upsertVendor: (vendor: Vendor) => void;
  /**
   * Close a shop. Its ledger lines stay: they carry a name snapshot, and the
   * party's spend history should not shrink because a shop burned down.
   */
  deleteVendor: (id: string) => void;
  /** Sell a shelf row to the party: stock down, ledger line written. */
  buyFromVendor: (
    req: Omit<BuyRequest, 'vendor' | 'sessionNumber'> & { vendorId: string },
  ) => { ok: true } | { ok: false; error: string };
  /** The party sells to the shop: paid out, and optionally back on the shelf. */
  sellToVendor: (
    req: Omit<SellRequest, 'vendor' | 'sessionNumber'> & { vendorId: string },
  ) => { ok: true } | { ok: false; error: string };
  /** Take a line back out — reverses the stock and drops it from the ledger. */
  undoLedgerEntry: (id: string) => void;

  upsertPartyMember: (member: PartyMember) => void;
  deletePartyMember: (id: string) => void;
  upsertSessionNote: (note: SessionNote) => void;
  deleteSessionNote: (id: string) => void;
  createBlankPartyMember: (name?: string) => string;
  /** Sheet-only patch — never writes live combat fields. */
  patchPartySheet: (id: string, patch: PartySheetPatch) => void;
  /** Live HP / slots / focus — never writes sheet fields. */
  patchPartyLive: (id: string, patch: PartyLivePatch) => void;
  /**
   * Damage / heal / temp for a hero. Routes to the linked combatant while
   * they are in the fight; otherwise updates party live HP directly.
   */
  applyPartyHpAdjust: (
    id: string,
    kind: 'damage' | 'heal' | 'temp',
    amount: number,
  ) => void;
  levelUpPartyMember: (id: string, input: LevelUpInput) => void;
  addPartyMemberToCombat: (id: string) => void;
  addWholePartyToCombat: () => void;
  /**
   * Sit a character out, or bring them back. Benching writes their live HP to
   * the sheet and takes the row off the tracker; the character is still on the
   * roster, so this is the non-destructive answer to "they're not in this one".
   * `silent` skips the toast — for callers benching several at once that say
   * so themselves.
   */
  setPartyMemberBenched: (
    id: string,
    benched: boolean,
    opts?: { silent?: boolean },
  ) => void;

  /**
   * Mark local state as matching the cloud row stamped `remoteUpdatedAt`.
   * Pass the edit sequence captured when the payload was built: if another edit
   * landed mid-upload the device stays dirty, so the already-scheduled follow-up
   * push is what clears it.
   */
  markCloudSynced: (remoteUpdatedAt: string | null, pushedSeq?: number) => void;
}

type StoreSet = (fn: (s: AppState) => Partial<AppState>) => void;

/** Round-end then round-start tracker ticks, for whatever just turned the round. */
function tickRoundTrackers(
  get: () => AppState,
  set: StoreSet,
  campaignId: string,
): void {
  const campaign = get().getActiveCampaign();
  if (!campaign) return;
  let trackers = campaign.trackers;
  const allEvents: ReturnType<typeof tickTrackers>['events'] = [];
  const endTick = tickTrackers(trackers, 'round-end');
  trackers = endTick.trackers;
  allEvents.push(...endTick.events);
  const startTick = tickTrackers(trackers, 'round-start');
  trackers = startTick.trackers;
  allEvents.push(...startTick.events);

  if (allEvents.length > 0) {
    set((s) => ({
      campaigns: s.campaigns.map((c) =>
        c.id === campaignId ? { ...c, trackers } : c,
      ),
    }));
    for (const ev of allEvents) {
      get().pushLog(ev.message, 'system');
      if (ev.filled) get().pushToast(ev.message);
    }
  }
}

export const useStore = create<AppState>()(
  persist(
    (set, get) => ({
      campaigns: [],
      activeCampaignId: null,
      encounters: [],
      combatByCampaign: {},
      log: [],
      settings: defaultSettings,
      undoStack: [],
      concentrationPrompts: [],
      initiativePromptOpen: false,
      toasts: [],
      cloudMeta: EMPTY_CLOUD_META,
      storageBlocked: null,

      markCloudSynced: (remoteUpdatedAt, pushedSeq) => {
        const stale = pushedSeq != null && pushedSeq !== currentEditSeq();
        set((s) => ({
          cloudMeta: {
            dirtySince: stale ? (s.cloudMeta.dirtySince ?? Date.now()) : null,
            lastSyncedAt: remoteUpdatedAt,
          },
        }));
      },

      getActiveCombat: () => {
        const { activeCampaignId, combatByCampaign } = get();
        if (!activeCampaignId) return EMPTY_COMBAT;
        return combatByCampaign[activeCampaignId] ?? EMPTY_COMBAT;
      },

      getActiveCampaign: () => {
        const { campaigns, activeCampaignId } = get();
        return campaigns.find((c) => c.id === activeCampaignId) ?? null;
      },

      createCampaign: (name, system = 'dnd5e') => {
        const id = crypto.randomUUID();
        const adapter = getSystemAdapter(system);
        const campaign: Campaign = {
          id,
          name,
          system,
          party: [],
          npcs: [],
          trackers: [],
          notes: '',
          sessionNotes: [],
          vendors: [],
          ledger: [],
          lastOpened: Date.now(),
          sessionNumber: 1,
        };
        set((s) => ({
          campaigns: [...s.campaigns, campaign],
          activeCampaignId: id,
          combatByCampaign: {
            ...s.combatByCampaign,
            [id]: emptyCombatState(),
          },
        }));
        get().pushLog(`Created campaign “${name}” (${adapter.label})`, 'system');
        return id;
      },

      updateCampaign: (id, patch) => {
        set((s) => ({
          campaigns: s.campaigns.map((c) =>
            c.id === id ? { ...c, ...patch, lastOpened: Date.now() } : c,
          ),
        }));
      },

      changeCampaignSystem: (id, system) => {
        const campaign = get().campaigns.find((c) => c.id === id);
        if (!campaign || campaign.system === system) return;

        const from = getSystemAdapter(campaign.system);
        const to = getSystemAdapter(system);
        const cleared = stripSystemSpecificCampaign(campaign, system);

        set((s) => ({
          campaigns: s.campaigns.map((c) =>
            c.id === id ? { ...cleared, lastOpened: Date.now() } : c,
          ),
          combatByCampaign: {
            ...s.combatByCampaign,
            [id]: {
              ...(s.combatByCampaign[id] ?? emptyCombatState()),
              combatants: (s.combatByCampaign[id]?.combatants ?? []).map((comb) =>
                to.clearCombatantResources(from.clearCombatantResources(comb)),
              ),
            },
          },
        }));
        get().pushLog(
          `System changed ${from.label} → ${to.label}. System-specific resources cleared.`,
          'system',
        );
      },

      deleteCampaign: (id) => {
        const wasActive = get().activeCampaignId === id;
        set((s) => {
          const remaining = s.campaigns.filter((c) => c.id !== id);
          const { [id]: _removed, ...restCombat } = s.combatByCampaign;
          void _removed;
          const nextActive = wasActive
            ? remaining
                .filter((c) => !c.archived)
                .sort((a, b) => b.lastOpened - a.lastOpened)[0]?.id ?? null
            : s.activeCampaignId;
          return {
            campaigns: remaining,
            activeCampaignId: nextActive,
            combatByCampaign: restCombat,
            ...(wasActive ? { log: [], undoStack: [] } : {}),
          };
        });
        if (wasActive && get().activeCampaignId) {
          get().syncPartyToTape();
        }
        schedulePortraitGc();
      },

      setCampaignArchived: (id, archived) => {
        const wasActive = get().activeCampaignId === id;
        set((s) => ({
          campaigns: s.campaigns.map((c) => (c.id === id ? { ...c, archived } : c)),
        }));
        if (archived && wasActive) {
          const next = get()
            .campaigns.filter((c) => !c.archived)
            .sort((a, b) => b.lastOpened - a.lastOpened)[0];
          get().setActiveCampaign(next?.id ?? null);
        }
      },

      setActiveCampaign: (id) => {
        set((s) => ({
          activeCampaignId: id,
          campaigns: s.campaigns.map((c) =>
            c.id === id ? { ...c, lastOpened: Date.now() } : c,
          ),
          log: [],
          undoStack: [],
        }));
        get().syncPartyToTape();
      },

      upsertEncounter: (encounter) => {
        set((s) => {
          const idx = s.encounters.findIndex((e) => e.id === encounter.id);
          if (idx === -1) return { encounters: [...s.encounters, encounter] };
          const next = [...s.encounters];
          next[idx] = encounter;
          return { encounters: next };
        });
      },

      deleteEncounter: (id) => {
        set((s) => ({ encounters: s.encounters.filter((e) => e.id !== id) }));
      },

      syncPartyToTape: () => {
        const { activeCampaignId, getActiveCampaign, getActiveCombat } = get();
        if (!activeCampaignId) return;
        const campaign = getActiveCampaign();
        if (!campaign) return;
        const before = getActiveCombat();
        const { combatants, changed } = applyPartyToCombatants(
          before.combatants,
          campaign.party,
          campaign.system,
        );
        if (!changed) return;
        // Benching drops a row, so the turn pointer has to follow whoever is
        // actually acting — an index alone slides onto the wrong combatant.
        const actorId = before.combatants[before.turnIndex]?.id;
        const stillSeated = actorId
          ? combatants.findIndex((c) => c.id === actorId)
          : -1;
        const turnIndex =
          stillSeated >= 0
            ? stillSeated
            : Math.min(before.turnIndex, Math.max(0, combatants.length - 1));
        set((s) => ({
          combatByCampaign: patchActiveCombat(
            s.combatByCampaign,
            activeCampaignId,
            { combatants, turnIndex },
          ),
        }));
      },

      clearEncounter: (opts) => {
        const { activeCampaignId, getActiveCampaign } = get();
        if (!activeCampaignId) return;
        const campaign = getActiveCampaign();
        const combat = get().getActiveCombat();
        const next = campaign
          ? combatKeepingParty(combat, campaign.party, campaign.system)
          : emptyCombatState();
        set((s) => ({
          combatByCampaign: patchActiveCombat(
            s.combatByCampaign,
            activeCampaignId,
            next,
          ),
          undoStack: [],
          concentrationPrompts: [],
        }));
        if (!opts?.silent) {
          get().pushLog('Encounter cleared (party stays on the tracker)', 'system');
        }
        requestCloudFlush();
      },

      endSession: () => {
        const { activeCampaignId, getActiveCombat, getActiveCampaign } = get();
        if (!activeCampaignId) return;
        const combat = getActiveCombat();
        const campaign = getActiveCampaign();
        const session = campaign?.sessionNumber ?? 1;

        if (campaign) {
          const npcResult = applyNpcHpWriteBack(
            campaign.npcs,
            combat.combatants,
            session,
          );
          const partyResult = applyPartyLiveWriteBack(
            campaign.party,
            combat.combatants,
          );
          const adapter = getSystemAdapter(campaign.system);
          const party =
            adapter.resources.kind === 'focus-hero'
              ? partyResult.party.map(resetHeroPointsForSession)
              : partyResult.party;
          const trackers = retainCampaignTrackers(campaign.trackers);
          set((s) => ({
            campaigns: s.campaigns.map((camp) =>
              camp.id === activeCampaignId
                ? {
                    ...camp,
                    npcs: npcResult.npcs,
                    party,
                    trackers,
                    sessionNumber: session + 1,
                  }
                : camp,
            ),
          }));
          for (const msg of npcResult.logs) get().pushLog(msg, 'system');
          for (const msg of partyResult.logs) get().pushLog(msg, 'system');
        }

        const ended = get().getActiveCampaign();
        const nextCombat = ended
          ? combatKeepingParty(combat, ended.party, ended.system)
          : emptyCombatState();
        const resetHero =
          ended && getSystemAdapter(ended.system).resources.kind === 'focus-hero';
        set((s) => ({
          combatByCampaign: patchActiveCombat(
            s.combatByCampaign,
            activeCampaignId,
            resetHero
              ? {
                  ...nextCombat,
                  combatants: nextCombat.combatants.map((c) =>
                    c.kind === 'pc'
                      ? { ...c, heroPoints: HERO_POINT_SESSION_START }
                      : c,
                  ),
                }
              : nextCombat,
          ),
          undoStack: [],
          concentrationPrompts: [],
        }));
        get().pushLog(`Session ${session} ended → session ${session + 1}`, 'system');
        requestCloudFlush();
      },

      loadEncounter: async (encounter, opts) => {
        const campaign = get().getActiveCampaign();
        const { activeCampaignId, settings } = get();
        if (!campaign || !activeCampaignId) {
          return { ok: false, error: 'No active campaign' };
        }
        if (encounter.system !== campaign.system) {
          return {
            ok: false,
            error: `System mismatch: encounter is ${encounter.system}`,
          };
        }

        const map = opts?.creatureIdMap ?? {};
        const omitC = new Set(opts?.omitCreatures ?? []);
        const omitN = new Set(opts?.omitNpcs ?? []);

        // Resolve everything before touching the tape. A creature that fails to
        // load halfway through used to leave the previous fight wiped and the
        // new one half-built, with no way back.
        const staged: Combatant[] = [];
        for (const entry of encounter.entries) {
          if (omitC.has(entry.creatureId)) continue;
          const resolvedId = map[entry.creatureId] ?? entry.creatureId;
          const block = await getCreatureById(resolvedId);
          if (!block) {
            return {
              ok: false,
              error: `Missing creature “${entry.nameSnapshot}” — resolve dependencies first`,
            };
          }
          staged.push(
            ...buildCombatantsFromStatBlock(block, {
              quantity: entry.quantity,
              hpMode: settings.hpRollMode,
              nameOverride: entry.nameOverride,
              hpOverride: entry.hpOverride,
            }),
          );
        }

        const npcIds = encounter.npcIds.filter((id) => !omitN.has(id));
        const missingNpc = npcIds.find(
          (id) => !campaign.npcs.some((n) => n.id === id),
        );
        if (missingNpc) {
          return {
            ok: false,
            error: 'Encounter references an NPC missing from this campaign — resolve dependencies first',
          };
        }

        // The creature reads above are async. If the DM switched campaigns
        // meanwhile, everything below would land in the wrong campaign's fight.
        if (get().activeCampaignId !== activeCampaignId) {
          return { ok: false, error: 'Campaign changed while the encounter was loading' };
        }

        // Replace current fight — no silent write-back
        get().clearEncounter({ silent: true });

        const liveLoot = activateLootForCombat(encounter.loot);
        set((s) => ({
          combatByCampaign: patchActiveCombat(s.combatByCampaign, activeCampaignId, {
            loot: liveLoot,
            sourceEncounterName: encounter.name,
          }),
        }));

        for (const c of staged) get().addCombatant(c);
        for (const npcId of npcIds) get().addNpcToCombat(npcId);

        // Re-running an encounter must not stack a second copy of its clocks.
        for (const preset of encounter.trackerPresets) {
          const existing = get()
            .getActiveCampaign()
            ?.trackers.find(
              (t) => t.name === preset.name && t.kind === preset.kind,
            );
          if (existing) {
            get().updateTracker(existing.id, {
              ...preset,
              scope: preset.scope ?? 'encounter',
            });
            continue;
          }
          get().addTracker({ ...preset, scope: preset.scope ?? 'encounter' });
        }

        // Encounters are enemy packs — the campaign party is always pulled in
        // so Run = enemies + heroes, never “remember All to combat.”
        const missing = partyMembersNotInCombat(
          campaign.party,
          get().getActiveCombat().combatants,
        );
        for (const m of missing) {
          get().addCombatant(partyMemberToCombatant(m));
        }

        get().upsertEncounter({
          ...encounter,
          timesRun: (encounter.timesRun ?? 0) + 1,
          lastRunAt: Date.now(),
        });

        const atTable = activeParty(campaign.party).length;
        const partyNote =
          missing.length > 0
            ? ` + ${missing.length} party member${missing.length === 1 ? '' : 's'}`
            : atTable > 0
              ? ' (party already on the tape)'
              : '';
        get().pushLog(`Loaded encounter “${encounter.name}”${partyNote}`, 'system');
        get().pushToast(
          atTable === 0
            ? campaign.party.length > 0
              ? `Loaded “${encounter.name}” — everyone is benched, bring someone back under Players`
              : `Loaded “${encounter.name}” — add player characters under Players`
            : liveLoot.length > 0
              ? `Loaded “${encounter.name}” — ${liveLoot.length} loot line${liveLoot.length === 1 ? '' : 's'} ready to award after the fight`
              : `Loaded “${encounter.name}” with your party — Start combat when ready`,
        );
        return { ok: true };
      },

      saveCombatAsEncounter: (name, tags) => {
        const campaign = get().getActiveCampaign();
        const combat = get().getActiveCombat();
        if (!campaign) return null;
        const encounter = encounterFromCombat({
          name: name.trim() || 'Untitled encounter',
          system: campaign.system,
          campaignTags: tags?.length ? tags : [campaign.name],
          combatants: combat.combatants,
          npcs: campaign.npcs,
          trackers: campaign.trackers,
          loot: lootForLibrary(combat.loot),
        });
        get().upsertEncounter(encounter);
        get().pushLog(`Saved encounter “${encounter.name}” to library`, 'system');
        return encounter.id;
      },

      importCampaignJson: (raw) => {
        const parsed = parseCampaignImport(raw);
        if (!parsed.ok) return parsed;
        // parseCampaignImport already re-keyed the campaign, its roster, and any
        // combatants pointing at it — re-rolling ids here would break those links.
        const camp = parsed.payload.campaign;
        set((s) => ({
          campaigns: [...s.campaigns, camp],
          activeCampaignId: camp.id,
          combatByCampaign: {
            ...s.combatByCampaign,
            [camp.id]: parsed.payload.combat ?? emptyCombatState(),
          },
        }));
        get().pushLog(`Imported campaign “${camp.name}”`, 'system');
        get().syncPartyToTape();
        return { ok: true, id: camp.id };
      },

      exportActiveCampaignJson: () => {
        const campaign = get().getActiveCampaign();
        if (!campaign) return null;
        const combat = get().getActiveCombat();
        const linked = get()
          .encounters.filter((e) =>
            e.campaignTags.some(
              (t) => t.toLowerCase() === campaign.name.toLowerCase(),
            ),
          )
          .map((e) => e.id);
        return JSON.stringify(
          exportCampaignPayload(campaign, combat, linked),
          null,
          2,
        );
      },

      addCombatant: (combatant) => {
        const { activeCampaignId, getActiveCampaign } = get();
        if (!activeCampaignId) return;
        const campaign = getActiveCampaign();
        const adapter = campaign ? getSystemAdapter(campaign.system) : null;
        const hydrated = {
          ...(adapter?.turnStructure === 'three-action'
            ? {
                ...combatant,
                actionsRemaining: combatant.actionsRemaining ?? 3,
                mapPenalty: combatant.mapPenalty ?? 0,
              }
            : combatant),
        };
        set((s) => ({
          combatByCampaign: patchActiveCombat(s.combatByCampaign, activeCampaignId, (c) => {
            const incoming = c.started
              ? hydrated
              : { ...hydrated, initiative: null };
            if (!c.started) {
              return { ...c, combatants: [...c.combatants, incoming] };
            }
            /*
             * Mid-fight arrivals slot into place; they do not re-sort the tape.
             * A DM who has hand-ordered a round — a readied action dropped to
             * the bottom, a summon placed on its summoner's count — should be
             * able to add one reinforcement without those choices rearranging
             * themselves underneath. Re-sorting stays available under More.
             */
            const at = initiativeInsertIndex(c.combatants, incoming.initiative);
            const combatants = [
              ...c.combatants.slice(0, at),
              incoming,
              ...c.combatants.slice(at),
            ];
            // An arrival above the current actor must not hand the turn on.
            const turnIndex = at <= c.turnIndex ? c.turnIndex + 1 : c.turnIndex;
            return { ...c, combatants, turnIndex };
          }),
        }));
        get().pushLog(`Added ${combatant.name}`, 'system');
      },

      removeCombatant: (id) => {
        const { activeCampaignId, getActiveCombat, getActiveCampaign } = get();
        if (!activeCampaignId) return;
        const combat = getActiveCombat();
        const removedIndex = combat.combatants.findIndex((c) => c.id === id);
        const target = removedIndex >= 0 ? combat.combatants[removedIndex] : undefined;
        const campaign = getActiveCampaign();
        if (
          target?.sourcePartyMemberId &&
          campaign?.party.some((p) => p.id === target.sourcePartyMemberId)
        ) {
          // Taking a PC off the tracker benches them: the sheet, its live HP
          // and the level log all stay put under Players. Deleting a character
          // is a separate, deliberate act over there.
          get().setPartyMemberBenched(target.sourcePartyMemberId, true);
          return;
        }
        if (!target) return;
        const adapter = getSystemAdapter(campaign?.system ?? 'dnd5e');
        const { combat: next, logs } = removeFromCombat(combat, id, adapter);
        set((s) => ({
          concentrationPrompts: s.concentrationPrompts.filter((p) => p.combatantId !== id),
          undoStack: s.undoStack.filter((u) => u.combatantId !== id),
          combatByCampaign: patchActiveCombat(s.combatByCampaign, activeCampaignId, next),
        }));
        get().pushLog(`Removed ${target.name}`, 'system');
        for (const entry of logs) get().pushLog(entry.message, entry.kind);
        if (next.round > combat.round) tickRoundTrackers(get, set, activeCampaignId);
      },

      updateCombatant: (id, patch) => {
        const { activeCampaignId } = get();
        if (!activeCampaignId) return;
        set((s) => ({
          combatByCampaign: patchActiveCombat(s.combatByCampaign, activeCampaignId, (c) => ({
            ...c,
            combatants: c.combatants.map((x) => (x.id === id ? { ...x, ...patch } : x)),
          })),
        }));
      },

      applyDamage: (id, amount, opts) => {
        get().applyDamageParts(id, [{ amount, type: opts?.type }], {
          nonLethal: opts?.nonLethal,
        });
      },

      applyDamageParts: (id, parts, opts) => {
        const { activeCampaignId, getActiveCombat, getActiveCampaign } = get();
        if (!activeCampaignId) return;
        const target = getActiveCombat().combatants.find((c) => c.id === id);
        if (!target) return;
        if (parts.length === 0) return;
        const system = getActiveCampaign()?.system;
        const downedModel = system != null ? getSystemAdapter(system).downedModel : null;
        const usesDeathSaves = downedModel === 'death-saves';
        // PF2e resistance and weakness are flat numbers ("fire 5"), not halve / double.
        const usesFlatTraits = system === 'pf2e';

        const resolved = parts.map((part) => {
          const type = part.type?.trim();
          const tier = type ? resistanceTier(target, type) : 'normal';
          const flat = type && usesFlatTraits ? flatTraitAmount(target, type, tier) : null;
          const incoming = Math.max(0, Math.floor(part.amount));
          return { type, tier, incoming, dealt: applyResistance(incoming, tier, flat) };
        });
        const dealt = resolved.reduce((sum, r) => sum + r.dealt, 0);

        const snapshot = undoSnapshotOf(target, 'damage');
        const next: Partial<Combatant> = applyDamagePure(target, dealt, {
          nonLethal: opts?.nonLethal,
          deathSaves: usesDeathSaves,
          dyingWounded: downedModel === 'dying-wounded',
        });

        // RAW: taking damage forces the save even when temp HP absorbs all of
        // it, and the DC is read off damage dealt rather than HP lost.
        // Each caster gets their own check, queued behind any still waiting;
        // a second hit on the same caster replaces their pending one.
        let concentrationPrompts = get().concentrationPrompts.filter(
          (p) => p.combatantId !== id,
        );
        const droppedConcentration = target.concentrating && dealt > 0 && (next.hp ?? 1) <= 0;
        if (droppedConcentration) {
          // 0 HP is incapacitated: concentration ends, no save to roll.
          next.concentrating = false;
        } else if (target.concentrating && dealt > 0) {
          concentrationPrompts = [
            ...concentrationPrompts,
            {
              combatantId: id,
              name: target.name,
              dc: concentrationDC(dealt),
              damage: dealt,
            },
          ];
        } else {
          concentrationPrompts = get().concentrationPrompts;
        }

        set((s) => ({
          undoStack: pushUndo(s.undoStack, snapshot),
          concentrationPrompts,
          combatByCampaign: patchActiveCombat(s.combatByCampaign, activeCampaignId, (c) => ({
            ...c,
            combatants: c.combatants.map((x) => (x.id === id ? { ...x, ...next } : x)),
          })),
        }));
        const describe = (r: (typeof resolved)[number]): string => {
          const typeBit = r.type ? ` ${r.type}` : '';
          const tierBit =
            r.tier === 'normal'
              ? ''
              : r.tier === 'immune'
                ? ' [immune]'
                : ` [${r.tier}${r.incoming !== r.dealt ? ` ${r.incoming}→${r.dealt}` : ''}]`;
          return `${r.dealt}${typeBit}${tierBit}`;
        };
        const breakdown =
          resolved.length > 1
            ? ` (${resolved.map(describe).join(' + ')})`
            : '';
        const head = resolved.length > 1 ? `${dealt}` : describe(resolved[0]!);
        const pulled = opts?.nonLethal ? ' non-lethal' : '';
        const knockout =
          next.unconscious && !target.unconscious ? ' — out cold' : '';
        get().pushLog(
          `${target.name} takes ${head}${pulled} damage${breakdown} → ${next.hp}/${target.maxHp}${knockout}`,
          'damage',
        );
        if (droppedConcentration) {
          get().pushLog(`${target.name} drops to 0 HP and loses concentration`, 'system');
        }
        if (next.deathSaves && next.deathSaves.failures !== target.deathSaves.failures) {
          get().pushLog(
            next.deathSaves.failures >= 3
              ? `${target.name} dies (${next.deathSaves.failures} death save failures)`
              : `${target.name} takes a death save failure (${next.deathSaves.failures}/3)`,
            'system',
          );
        }
        if (next.dying != null && next.dying !== (target.dying ?? 0)) {
          get().pushLog(
            isPf2eDead({ conditions: target.conditions, dying: next.dying })
              ? `${target.name} dies (Dying ${next.dying})`
              : `${target.name} is Dying ${next.dying}${target.wounded ? ` (Wounded ${target.wounded})` : ''}`,
            'system',
          );
        }
      },

      reviveCombatant: (id, hp = 1) => {
        const { activeCampaignId, getActiveCombat } = get();
        if (!activeCampaignId) return;
        const target = getActiveCombat().combatants.find((c) => c.id === id);
        if (!target) return;
        if (target.hp > 0) {
          get().pushToast(`${target.name} is already up`);
          return;
        }
        const next = revivePure(target, hp);
        set((s) => ({
          concentrationPrompts: s.concentrationPrompts.filter((p) => p.combatantId !== id),
          combatByCampaign: patchActiveCombat(
            s.combatByCampaign,
            activeCampaignId,
            (c) => ({
              ...c,
              combatants: c.combatants.map((x) =>
                x.id === id ? { ...x, ...next } : x,
              ),
            }),
          ),
        }));
        get().pushLog(
          `${target.name} is back up → ${next.hp}/${target.maxHp}`,
          'heal',
        );
      },

      applyHealing: (id, amount) => {
        const { activeCampaignId, getActiveCombat } = get();
        if (!activeCampaignId) return;
        const target = getActiveCombat().combatants.find((c) => c.id === id);
        if (!target) return;

        const snapshot = undoSnapshotOf(target, 'heal');
        const next = applyHealingPure(target, amount);

        set((s) => ({
          undoStack: pushUndo(s.undoStack, snapshot),
          combatByCampaign: patchActiveCombat(s.combatByCampaign, activeCampaignId, (c) => ({
            ...c,
            combatants: c.combatants.map((x) => (x.id === id ? { ...x, ...next } : x)),
          })),
        }));
        get().pushLog(
          `${target.name} heals ${Math.floor(amount)} → ${next.hp}/${target.maxHp}${
            next.wounded != null && next.wounded !== (target.wounded ?? 0)
              ? ` — no longer dying, Wounded ${next.wounded}`
              : ''
          }`,
          'heal',
        );
      },

      setTempHp: (id, amount) => {
        const { activeCampaignId, getActiveCombat } = get();
        if (!activeCampaignId) return;
        const target = getActiveCombat().combatants.find((c) => c.id === id);
        if (!target) return;

        const snapshot = undoSnapshotOf(target, 'temp');
        const tempHp = setTempHpPure(amount);

        set((s) => ({
          undoStack: pushUndo(s.undoStack, snapshot),
          combatByCampaign: patchActiveCombat(s.combatByCampaign, activeCampaignId, (c) => ({
            ...c,
            combatants: c.combatants.map((x) => (x.id === id ? { ...x, tempHp } : x)),
          })),
        }));
        get().pushLog(`${target.name} temp HP set to ${tempHp}`, 'heal');
      },

      rollDeathSave: (id) => {
        const { activeCampaignId, getActiveCombat, getActiveCampaign } = get();
        if (!activeCampaignId) return;
        const target = getActiveCombat().combatants.find((c) => c.id === id);
        if (!target || target.kind !== 'pc' || target.hp > 0) return;
        // Death saves are 5e's. At a PF2e table the same shortcut, palette
        // entry or button rolls the recovery check instead.
        const system = getActiveCampaign()?.system;
        if (system && getSystemAdapter(system).downedModel !== 'death-saves') {
          get().rollRecoveryCheck(id);
          return;
        }
        // Three failures is dead and three successes is stable: neither rolls.
        if (target.deathSaves.failures >= 3 || target.deathSaves.successes >= 3) return;
        // Knocked out is stable: nothing to roll, however the save is reached
        // (row button, shortcut, command palette).
        if (target.unconscious) {
          get().pushToast(`${target.name} is out cold, not dying`);
          return;
        }

        const roll = rollExpression('d20').total;
        const outcome = resolveDeathSave(target.deathSaves, roll);

        if (outcome.kind === 'revive') {
          set((s) => ({
            combatByCampaign: patchActiveCombat(s.combatByCampaign, activeCampaignId, (c) => ({
              ...c,
              combatants: c.combatants.map((x) =>
                x.id === id
                  ? { ...x, hp: 1, deathSaves: { successes: 0, failures: 0 } }
                  : x,
              ),
            })),
          }));
          get().pushLog(`${target.name} death save ${roll} — nat 20, back at 1 HP!`, 'system');
          return;
        }

        set((s) => ({
          combatByCampaign: patchActiveCombat(s.combatByCampaign, activeCampaignId, (c) => ({
            ...c,
            combatants: c.combatants.map((x) =>
              x.id === id
                ? {
                    ...x,
                    deathSaves: {
                      successes: outcome.successes,
                      failures: outcome.failures,
                    },
                  }
                : x,
            ),
          })),
        }));
        const label =
          outcome.kind === 'dead'
            ? `death save ${roll} — dead`
            : outcome.kind === 'success'
              ? `death save ${roll} — success (${outcome.successes}/3)`
              : `death save ${roll} — failure (${outcome.failures}/3)`;
        get().pushLog(`${target.name} ${label}`, 'system');
      },

      rollRecoveryCheck: (id) => {
        const { activeCampaignId, getActiveCombat } = get();
        if (!activeCampaignId) return;
        const target = getActiveCombat().combatants.find((c) => c.id === id);
        if (!target || target.kind !== 'pc' || target.hp > 0) return;
        if (target.unconscious) {
          get().pushToast(`${target.name} is out cold, not dying`);
          return;
        }
        // Not dying (stable at 0) or already dead: nothing to roll.
        if ((target.dying ?? 0) <= 0 || isPf2eDead(target)) return;

        const roll = rollExpression('d20').total;
        const r = resolveRecoveryCheck(target, roll);
        set((s) => ({
          combatByCampaign: patchActiveCombat(s.combatByCampaign, activeCampaignId, (c) => ({
            ...c,
            combatants: c.combatants.map((x) =>
              x.id === id ? { ...x, dying: r.dying, wounded: r.wounded } : x,
            ),
          })),
        }));
        const degree = r.degree.replace('-', ' ');
        const result =
          r.outcome === 'dead'
            ? `dead (Dying ${r.dying})`
            : r.outcome === 'stable'
              ? `stable, no longer dying (Wounded ${r.wounded})`
              : `Dying ${r.dying}`;
        get().pushLog(
          `${target.name} recovery check ${roll} vs DC ${r.dc} — ${degree}: ${result}`,
          'system',
        );
      },

      setDyingWounded: (id, patch) => {
        const { activeCampaignId, getActiveCombat } = get();
        if (!activeCampaignId) return;
        const target = getActiveCombat().combatants.find((c) => c.id === id);
        if (!target) return;
        const clamp = (n: number, max: number) => Math.max(0, Math.min(max, Math.floor(n)));
        const next: Partial<Combatant> = {};
        if (patch.dying != null) next.dying = clamp(patch.dying, pf2eDeathThreshold(target));
        if (patch.wounded != null) next.wounded = clamp(patch.wounded, 9);
        set((s) => ({
          combatByCampaign: patchActiveCombat(s.combatByCampaign, activeCampaignId, (c) => ({
            ...c,
            combatants: c.combatants.map((x) => (x.id === id ? { ...x, ...next } : x)),
          })),
        }));
        const bits = [
          next.dying != null && next.dying !== (target.dying ?? 0) ? `Dying ${next.dying}` : null,
          next.wounded != null && next.wounded !== (target.wounded ?? 0)
            ? `Wounded ${next.wounded}`
            : null,
        ].filter(Boolean);
        if (bits.length) get().pushLog(`${target.name}: ${bits.join(', ')}`, 'condition');
      },

      addLairAction: () => {
        const { activeCampaignId } = get();
        if (!activeCampaignId) return;
        const lair = createCombatant({
          name: 'Lair',
          kind: 'lair',
          initiative: null,
          dex: 10,
          ac: 0,
          hp: 1,
          maxHp: 1,
          hidden: false,
        });
        get().addCombatant(lair);
        if (get().getActiveCombat().started) get().sortByInitiative();
      },

      addCondition: (id, condition) => {
        const { activeCampaignId, getActiveCombat } = get();
        if (!activeCampaignId) return;
        const target = getActiveCombat().combatants.find((c) => c.id === id);
        if (!target) return;
        set((s) => ({
          combatByCampaign: patchActiveCombat(s.combatByCampaign, activeCampaignId, (c) => ({
            ...c,
            combatants: c.combatants.map((x) =>
              x.id === id
                ? { ...x, conditions: [...x.conditions.filter((q) => q.name !== condition.name), condition] }
                : x,
            ),
          })),
        }));
        get().pushLog(`${target.name} gains ${condition.name}${condition.value != null ? ` ${condition.value}` : ''}`, 'condition');
      },

      removeCondition: (id, name) => {
        const { activeCampaignId, getActiveCombat } = get();
        if (!activeCampaignId) return;
        const target = getActiveCombat().combatants.find((c) => c.id === id);
        if (!target) return;
        set((s) => ({
          combatByCampaign: patchActiveCombat(s.combatByCampaign, activeCampaignId, (c) => ({
            ...c,
            combatants: c.combatants.map((x) =>
              x.id === id
                ? { ...x, conditions: x.conditions.filter((q) => q.name !== name) }
                : x,
            ),
          })),
        }));
        get().pushLog(`${target.name}: ${name} removed`, 'condition');
      },

      clearConcentrationPrompt: () =>
        set((s) => ({ concentrationPrompts: s.concentrationPrompts.slice(1) })),

      rollConcentrationSave: () => {
        const prompt = get().concentrationPrompts[0];
        if (!prompt) return;
        const target = get().getActiveCombat().combatants.find((c) => c.id === prompt.combatantId);
        if (!target) {
          get().clearConcentrationPrompt();
          return;
        }
        const { roll, total, mod } = rollAbilitySave(target, 'con');
        const success = total >= prompt.dc;
        if (!success) {
          get().updateCombatant(target.id, { concentrating: false });
        }
        get().pushLog(
          `${target.name} concentration DC ${prompt.dc}: ${roll}${mod >= 0 ? `+${mod}` : mod}=${total} — ${success ? 'holds' : 'drops'}`,
          'system',
        );
        get().clearConcentrationPrompt();
      },

      dropConcentration: () => {
        const prompt = get().concentrationPrompts[0];
        if (!prompt) return;
        get().updateCombatant(prompt.combatantId, { concentrating: false });
        get().pushLog(`${prompt.name} drops concentration`, 'system');
        get().clearConcentrationPrompt();
      },

      nextTurn: () => {
        const { activeCampaignId, getActiveCombat, getActiveCampaign } = get();
        if (!activeCampaignId) return;
        const combat = getActiveCombat();
        if (!combat.started || combat.combatants.length === 0) return;
        const adapter = getSystemAdapter(getActiveCampaign()?.system ?? 'dnd5e');
        const prevRound = combat.round;
        const { combat: next, logs } = advanceCombatTurn(combat, adapter);
        set((s) => ({
          combatByCampaign: patchActiveCombat(s.combatByCampaign, activeCampaignId, next),
        }));
        for (const entry of logs) {
          get().pushLog(entry.message, entry.kind);
        }

        if (next.round > prevRound) tickRoundTrackers(get, set, activeCampaignId);
      },

      prevTurn: () => {
        const { activeCampaignId, getActiveCombat } = get();
        if (!activeCampaignId) return;
        const combat = getActiveCombat();
        if (!combat.started || combat.combatants.length === 0) return;

        let turnIndex = combat.turnIndex - 1;
        let round = combat.round;
        if (turnIndex < 0) {
          if (round <= 1) return;
          round -= 1;
          turnIndex = combat.combatants.length - 1;
        }

        set((s) => ({
          combatByCampaign: patchActiveCombat(s.combatByCampaign, activeCampaignId, {
            turnIndex,
            round,
          }),
        }));
        const active = combat.combatants[turnIndex];
        get().pushLog(`Back — Round ${round}, ${active?.name ?? '—'}`, 'turn');
      },

      openInitiativePrompt: () => {
        const { activeCampaignId, getActiveCombat } = get();
        if (!activeCampaignId) return;
        if (getActiveCombat().started) {
          get().pushToast('Combat is already underway');
          return;
        }
        pullMissingParty(get);
        if (get().getActiveCombat().combatants.length === 0) {
          get().pushToast('Add combatants before starting');
          return;
        }
        set({ initiativePromptOpen: true });
      },

      closeInitiativePrompt: () => set({ initiativePromptOpen: false }),

      startCombat: (initiatives) => {
        const { activeCampaignId, getActiveCombat, getActiveCampaign } = get();
        if (!activeCampaignId) return;
        const campaign = getActiveCampaign();
        const adapter = getSystemAdapter(campaign?.system ?? 'dnd5e');

        // The party is the permanent baseline — pull in any PC who isn't
        // already on the tape. Dedupe via sourcePartyMemberId.
        pullMissingParty(get);

        const listed = getActiveCombat().combatants;
        const settings = get().settings;
        const withInit = initiatives
          ? applyInitiativeMap(listed, initiatives)
          : fillMissingInitiatives(
              listed,
              settings.initiativeMode,
              adapter,
            );
        const sorted = sortCombatants(withInit);
        const prior = getActiveCombat();
        const { combat, logs } = beginCombat(sorted, adapter, {
          loot: prior.loot ?? [],
          sourceEncounterName: prior.sourceEncounterName,
        });
        set((s) => ({
          combatByCampaign: patchActiveCombat(s.combatByCampaign, activeCampaignId, combat),
          initiativePromptOpen: false,
        }));
        for (const entry of logs) {
          get().pushLog(entry.message, entry.kind);
        }
      },

      seatArrivals: (initiatives) => {
        const { activeCampaignId, getActiveCombat } = get();
        if (!activeCampaignId) return;
        const joining = getActiveCombat().combatants.filter((c) =>
          Object.prototype.hasOwnProperty.call(initiatives, c.id),
        );
        if (joining.length === 0) return;
        set((s) => ({
          combatByCampaign: patchActiveCombat(
            s.combatByCampaign,
            activeCampaignId,
            (c) => {
              const { combatants, turnIndex } = seatArrivals(
                c.combatants,
                c.turnIndex,
                initiatives,
              );
              return { ...c, combatants, turnIndex };
            },
          ),
        }));
        get().pushLog(
          `Joined the round — ${joining
            .map((c) => `${c.name} on ${initiatives[c.id]}`)
            .join(', ')}`,
          'turn',
        );
      },

      endCombat: () => {
        const { activeCampaignId, getActiveCombat, getActiveCampaign } = get();
        if (!activeCampaignId) return;
        const combat = getActiveCombat();
        const campaign = getActiveCampaign();
        const session = campaign?.sessionNumber ?? 1;

        if (campaign) {
          const npcResult = applyNpcHpWriteBack(
            campaign.npcs,
            combat.combatants,
            session,
          );
          const partyResult = applyPartyLiveWriteBack(
            campaign.party,
            combat.combatants,
          );
          const trackers = retainCampaignTrackers(campaign.trackers);

          set((s) => ({
            campaigns: s.campaigns.map((camp) =>
              camp.id === activeCampaignId
                ? {
                    ...camp,
                    npcs: npcResult.npcs,
                    party: partyResult.party,
                    trackers,
                  }
                : camp,
            ),
          }));
          for (const msg of npcResult.logs) get().pushLog(msg, 'system');
          for (const msg of partyResult.logs) get().pushLog(msg, 'system');
        }

        set((s) => ({
          combatByCampaign: patchActiveCombat(
            s.combatByCampaign,
            activeCampaignId,
            campaign
              ? combatKeepingParty(combat, campaign.party, campaign.system)
              : emptyCombatState(),
          ),
          undoStack: [],
          concentrationPrompts: [],
        }));
        get().pushLog('Combat ended', 'system');
        requestCloudFlush();
      },

      awardLoot: (id) => {
        const { activeCampaignId, getActiveCombat, getActiveCampaign } = get();
        if (!activeCampaignId) return;
        const combat = getActiveCombat();
        const line = combat.loot.find((l) => l.id === id);
        if (!line || line.awarded || !line.text.trim()) return;
        const campaign = getActiveCampaign();
        const encounterName = combat.sourceEncounterName ?? 'Encounter';
        const nextLoot = markLootAwarded(combat.loot, id);
        set((s) => ({
          combatByCampaign: patchActiveCombat(s.combatByCampaign, activeCampaignId, {
            loot: nextLoot,
          }),
        }));
        get().pushLog(formatLootAwardLog(line, encounterName), lootLogKind());
        if (campaign) {
          const note = appendLootToSessionNotes(
            campaign.sessionNotes ?? [],
            campaign.sessionNumber ?? 1,
            encounterName,
            [line],
          );
          get().upsertSessionNote(note);
        }
        get().pushToast(`Awarded: ${line.text.trim()}`);
      },

      awardAllLoot: () => {
        const { activeCampaignId, getActiveCombat, getActiveCampaign } = get();
        if (!activeCampaignId) return;
        const combat = getActiveCombat();
        const pending = pendingLoot(combat.loot);
        if (pending.length === 0) return;
        const campaign = getActiveCampaign();
        const encounterName = combat.sourceEncounterName ?? 'Encounter';
        set((s) => ({
          combatByCampaign: patchActiveCombat(s.combatByCampaign, activeCampaignId, {
            loot: markAllLootAwarded(combat.loot),
          }),
        }));
        for (const line of pending) {
          get().pushLog(formatLootAwardLog(line, encounterName), lootLogKind());
        }
        if (campaign) {
          const note = appendLootToSessionNotes(
            campaign.sessionNotes ?? [],
            campaign.sessionNumber ?? 1,
            encounterName,
            pending,
          );
          get().upsertSessionNote(note);
        }
        get().pushToast(
          pending.length === 1
            ? `Awarded: ${pending[0]!.text.trim()}`
            : `Awarded ${pending.length} loot lines`,
        );
      },

      clearAwardedLoot: () => {
        const { activeCampaignId, getActiveCombat } = get();
        if (!activeCampaignId) return;
        const next = stripAwardedLoot(getActiveCombat().loot);
        if (next.length === getActiveCombat().loot.length) return;
        set((s) => ({
          combatByCampaign: patchActiveCombat(s.combatByCampaign, activeCampaignId, {
            loot: next,
          }),
        }));
        get().pushLog('Awarded loot cleared from the tracker', 'system');
      },

      moveCombatant: (id, toIndex) => {
        const { activeCampaignId, getActiveCombat } = get();
        if (!activeCampaignId) return;
        const combat = getActiveCombat();
        const from = combat.combatants.findIndex((c) => c.id === id);
        if (from < 0) return;
        const to = Math.max(0, Math.min(combat.combatants.length - 1, toIndex));
        if (to === from) return;

        const activeId = combat.combatants[combat.turnIndex]?.id;
        const moved = moveInOrder(combat.combatants, from, to);
        const target = moved[to]!;
        const initiative = combat.started
          ? initiativeForSlot(
              moved[to - 1]?.initiative ?? null,
              moved[to + 1]?.initiative ?? null,
              target.initiative,
            )
          : target.initiative;
        const combatants = moved.map((c, i) =>
          i === to ? { ...c, initiative } : c,
        );
        // Follow the actor, not the slot: reordering must never pass the turn.
        const turnIndex = activeId
          ? Math.max(0, combatants.findIndex((c) => c.id === activeId))
          : combat.turnIndex;

        set((s) => ({
          combatByCampaign: patchActiveCombat(s.combatByCampaign, activeCampaignId, {
            combatants,
            turnIndex,
          }),
        }));
        const renumbered =
          initiative !== target.initiative ? ` — initiative ${initiative}` : '';
        get().pushLog(`${target.name} moved to slot ${to + 1}${renumbered}`, 'system');
      },

      sortByInitiative: () => {
        const { activeCampaignId, getActiveCombat } = get();
        if (!activeCampaignId) return;
        const combat = getActiveCombat();
        if (!combat.started) return;
        const combatants = sortCombatants(combat.combatants);
        // Re-sorting mid-fight must not hand the turn to whoever floated to the
        // top — follow the combatant whose turn it currently is.
        const activeId = combat.combatants[combat.turnIndex]?.id;
        const turnIndex =
          combat.started && activeId
            ? Math.max(0, combatants.findIndex((c) => c.id === activeId))
            : 0;
        set((s) => ({
          combatByCampaign: patchActiveCombat(s.combatByCampaign, activeCampaignId, {
            combatants,
            turnIndex,
          }),
        }));
      },

      shortRest: () => {
        const { activeCampaignId } = get();
        if (!activeCampaignId) return;
        set((s) => ({
          combatByCampaign: patchActiveCombat(s.combatByCampaign, activeCampaignId, (c) => ({
            ...c,
            combatants: c.combatants.map(shortRestCombatant),
          })),
        }));
        get().pushLog('Short rest — short-rest abilities recharged', 'system');
      },

      longRest: () => {
        const { activeCampaignId, getActiveCampaign } = get();
        if (!activeCampaignId) return;
        const adapter = getSystemAdapter(getActiveCampaign()?.system ?? 'dnd5e');
        set((s) => ({
          combatByCampaign: patchActiveCombat(s.combatByCampaign, activeCampaignId, (c) => ({
            ...c,
            combatants: c.combatants.map((comb) => {
              const rested = longRestCombatant(comb);
              if (adapter.downedModel === 'dying-wounded') {
                // Full HP and a rest clear Wounded as well as Dying.
                return { ...rested, dying: 0, wounded: 0 };
              }
              return rested;
            }),
          })),
          campaigns: s.campaigns.map((camp) =>
            camp.id === activeCampaignId
              ? {
                  ...camp,
                  party: camp.party.map(longRestPartyMember),
                }
              : camp,
          ),
        }));
        get().pushLog('Long rest — HP, slots, and daily resources restored', 'system');
      },

      pushLog: (message, kind = 'info') => {
        const entry: LogEntry = {
          id: crypto.randomUUID(),
          at: Date.now(),
          message,
          kind,
        };
        set((s) => ({ log: [...s.log, entry].slice(-200) }));
      },

      pushToast: (message) => {
        const id = crypto.randomUUID();
        set((s) => ({
          toasts: [...s.toasts, { id, message, at: Date.now() }].slice(-5),
        }));
        window.setTimeout(() => get().dismissToast(id), 5000);
      },

      dismissToast: (id) => {
        set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
      },

      undoLast: () => {
        const { activeCampaignId, undoStack, getActiveCombat } = get();
        if (!activeCampaignId || undoStack.length === 0) return;
        const snapshot = undoStack[undoStack.length - 1]!;
        const target = getActiveCombat().combatants.find(
          (c) => c.id === snapshot.combatantId,
        );
        if (!target) {
          set((s) => ({ undoStack: s.undoStack.slice(0, -1) }));
          return;
        }
        set((s) => ({
          undoStack: s.undoStack.slice(0, -1),
          // Damage that opened a concentration check is no longer the live state.
          concentrationPrompts: s.concentrationPrompts.filter((p) => p.combatantId !== snapshot.combatantId),
          combatByCampaign: patchActiveCombat(s.combatByCampaign, activeCampaignId, (c) => ({
            ...c,
            combatants: c.combatants.map((x) =>
              x.id === snapshot.combatantId
                ? {
                    ...x,
                    hp: snapshot.hp,
                    tempHp: snapshot.tempHp,
                    deathSaves: snapshot.deathSaves,
                    unconscious: snapshot.unconscious,
                    // A lethal hit drops concentration; undoing the hit restores it.
                    concentrating: snapshot.concentrating ?? x.concentrating,
                    ...(x.dying != null || snapshot.dying != null
                      ? { dying: snapshot.dying ?? 0 }
                      : {}),
                    ...(x.wounded != null || snapshot.wounded != null
                      ? { wounded: snapshot.wounded ?? 0 }
                      : {}),
                  }
                : x,
            ),
          })),
        }));
        get().pushLog(`Undo ${snapshot.kind} on ${snapshot.name}`, 'system');
        get().pushToast(`Undid ${snapshot.kind} on ${snapshot.name}`);
      },

      updateSettings: (patch) => {
        set((s) => ({ settings: { ...s.settings, ...patch } }));
      },

      addTracker: (tracker) => {
        const { activeCampaignId } = get();
        if (!activeCampaignId) return;
        const record: Tracker = {
          ...tracker,
          id: tracker.id ?? crypto.randomUUID(),
        };
        set((s) => ({
          campaigns: s.campaigns.map((c) =>
            c.id === activeCampaignId
              ? { ...c, trackers: [...c.trackers, record] }
              : c,
          ),
        }));
        get().pushLog(
          record.kind === 'clock'
            ? `Clock “${record.name}” (${record.max} segments)`
            : `Counter “${record.name}”`,
          'system',
        );
      },

      updateTracker: (id, patch) => {
        const { activeCampaignId, getActiveCampaign } = get();
        if (!activeCampaignId) return;
        const prev = getActiveCampaign()?.trackers.find((t) => t.id === id);
        set((s) => ({
          campaigns: s.campaigns.map((c) =>
            c.id === activeCampaignId
              ? {
                  ...c,
                  trackers: c.trackers.map((t) =>
                    t.id === id ? { ...t, ...patch } : t,
                  ),
                }
              : c,
          ),
        }));
        const next = get().getActiveCampaign()?.trackers.find((t) => t.id === id);
        if (
          prev &&
          next &&
          next.kind === 'clock' &&
          next.max != null &&
          next.value >= next.max &&
          prev.value < next.max
        ) {
          const msg = `Clock “${next.name}” is full (${next.value}/${next.max})`;
          get().pushLog(msg, 'system');
          get().pushToast(msg);
        }
      },

      removeTracker: (id) => {
        const { activeCampaignId } = get();
        if (!activeCampaignId) return;
        set((s) => ({
          campaigns: s.campaigns.map((c) =>
            c.id === activeCampaignId
              ? { ...c, trackers: c.trackers.filter((t) => t.id !== id) }
              : c,
          ),
        }));
      },

      upsertNpc: (npc) => {
        const { activeCampaignId } = get();
        if (!activeCampaignId) return;
        set((s) => ({
          campaigns: s.campaigns.map((c) => {
            if (c.id !== activeCampaignId) return c;
            const idx = c.npcs.findIndex((n) => n.id === npc.id);
            if (idx === -1) return { ...c, npcs: [...c.npcs, npc] };
            const npcs = [...c.npcs];
            npcs[idx] = npc;
            return { ...c, npcs };
          }),
        }));
        const linked = get()
          .getActiveCombat()
          .combatants.filter((c) => c.sourceNpcId === npc.id && c.name !== npc.name);
        for (const c of linked) {
          get().updateCombatant(c.id, { name: npc.name });
        }
      },

      deleteNpc: (id) => {
        const { activeCampaignId, getActiveCombat } = get();
        if (!activeCampaignId) return;
        const linked = getActiveCombat().combatants.filter(
          (c) => c.sourceNpcId === id,
        );
        set((s) => ({
          campaigns: s.campaigns.map((c) =>
            c.id === activeCampaignId
              ? { ...c, npcs: c.npcs.filter((n) => n.id !== id) }
              : c,
          ),
        }));
        for (const c of linked) get().removeCombatant(c.id);
        get().pushLog('Deleted NPC', 'system');
        schedulePortraitGc();
      },

      createNpcFromStatBlock: (block, name) => {
        const npc = npcFromStatBlock(block, {
          name,
          writeBackHp: true,
        });
        get().upsertNpc(npc);
        get().pushLog(`NPC “${npc.name}” added to roster`, 'system');
        return npc.id;
      },

      addNpcToCombat: (npcId) => {
        const campaign = get().getActiveCampaign();
        if (!campaign) return;
        const npc = campaign.npcs.find((n) => n.id === npcId);
        if (!npc) return;

        if (npc.kind === 'statted' && npc.statBlock) {
          const block = {
            ...npc.statBlock,
            name: npc.name,
            ac: npc.statBlock.ac,
            hpAvg: npc.persistentHp?.max ?? npc.statBlock.hpAvg,
          };
          const [combatant] = buildCombatantsFromStatBlock(block, {
            quantity: 1,
            hpMode: 'average',
            nameOverride: npc.name,
            hpOverride: npc.persistentHp?.current ?? block.hpAvg,
          });
          if (!combatant) return;
          combatant.sourceNpcId = npc.id;
          combatant.ac = npc.statBlock.ac;
          get().addCombatant(combatant);
          return;
        }

        // Character NPC — minimal combatant shell
        const hp = npc.persistentHp?.current ?? npc.persistentHp?.max ?? 10;
        const maxHp = npc.persistentHp?.max ?? hp;
        get().addCombatant(
          createCombatant({
            name: npc.name,
            kind: 'npc',
            sourceNpcId: npc.id,
            hp,
            maxHp,
            ac: 10,
            initiative: null,
          }),
        );
      },

      upsertVendor: (vendor) => {
        const { activeCampaignId } = get();
        if (!activeCampaignId) return;
        set((s) => ({
          campaigns: s.campaigns.map((c) => {
            if (c.id !== activeCampaignId) return c;
            const vendors = c.vendors ?? [];
            const idx = vendors.findIndex((v) => v.id === vendor.id);
            if (idx === -1) return { ...c, vendors: [...vendors, vendor] };
            const next = [...vendors];
            next[idx] = vendor;
            return { ...c, vendors: next };
          }),
        }));
      },

      deleteVendor: (id) => {
        const { activeCampaignId } = get();
        if (!activeCampaignId) return;
        const vendor = findVendor(get().getActiveCampaign()?.vendors, id);
        set((s) => ({
          campaigns: s.campaigns.map((c) =>
            c.id === activeCampaignId
              ? { ...c, vendors: (c.vendors ?? []).filter((v) => v.id !== id) }
              : c,
          ),
        }));
        if (vendor) {
          get().pushLog(`Closed shop “${vendor.name}”`, 'system');
        }
      },

      buyFromVendor: (req) => {
        const { activeCampaignId } = get();
        const campaign = get().getActiveCampaign();
        if (!campaign || !activeCampaignId) {
          return { ok: false, error: 'No campaign open.' };
        }
        const vendor = findVendor(campaign.vendors, req.vendorId);
        if (!vendor) return { ok: false, error: 'That shop is gone.' };
        const result = buyFromVendorPure({
          ...req,
          vendor,
          sessionNumber: campaign.sessionNumber ?? 1,
        });
        if (!result.ok) return result;
        set((s) => ({
          campaigns: withTrade(
            s.campaigns,
            activeCampaignId,
            result.vendor,
            result.entry,
          ),
        }));
        const price = formatCoins(
          result.entry.totalCp,
          getSystemAdapter(campaign.system).currency,
        );
        get().pushLog(formatTradeLog(result.entry, price), 'system');
        get().pushToast(`${result.entry.itemName} — ${price}`);
        return { ok: true };
      },

      sellToVendor: (req) => {
        const { activeCampaignId } = get();
        const campaign = get().getActiveCampaign();
        if (!campaign || !activeCampaignId) {
          return { ok: false, error: 'No campaign open.' };
        }
        const vendor = findVendor(campaign.vendors, req.vendorId);
        if (!vendor) return { ok: false, error: 'That shop is gone.' };
        const result = sellToVendorPure({
          ...req,
          vendor,
          sessionNumber: campaign.sessionNumber ?? 1,
        });
        if (!result.ok) return result;
        set((s) => ({
          campaigns: withTrade(
            s.campaigns,
            activeCampaignId,
            result.vendor,
            result.entry,
          ),
        }));
        const price = formatCoins(
          result.entry.totalCp,
          getSystemAdapter(campaign.system).currency,
        );
        get().pushLog(formatTradeLog(result.entry, price), 'system');
        get().pushToast(`Paid out ${price}`);
        return { ok: true };
      },

      undoLedgerEntry: (id) => {
        const { activeCampaignId } = get();
        const campaign = get().getActiveCampaign();
        if (!campaign || !activeCampaignId) return;
        const entry = (campaign.ledger ?? []).find((e) => e.id === id);
        if (!entry) return;
        const vendor = findVendor(campaign.vendors, entry.vendorId);
        const restored = vendor ? reverseStock(vendor, entry) : null;
        set((s) => ({
          campaigns: s.campaigns.map((c) => {
            if (c.id !== activeCampaignId) return c;
            return {
              ...c,
              vendors: restored
                ? (c.vendors ?? []).map((v) =>
                    v.id === restored.id ? restored : v,
                  )
                : (c.vendors ?? []),
              ledger: (c.ledger ?? []).filter((e) => e.id !== id),
            };
          }),
        }));
        const price = formatCoins(
          entry.totalCp,
          getSystemAdapter(campaign.system).currency,
        );
        get().pushLog(`Reversed — ${formatTradeLog(entry, price)}`, 'system');
        get().pushToast('Line removed; shelf and totals put back');
      },

      upsertPartyMember: (member) => {
        const { activeCampaignId } = get();
        if (!activeCampaignId) return;
        const withCampaign = { ...member, campaignId: activeCampaignId };
        set((s) => ({
          campaigns: s.campaigns.map((c) => {
            if (c.id !== activeCampaignId) return c;
            const idx = c.party.findIndex((p) => p.id === withCampaign.id);
            if (idx === -1) return { ...c, party: [...c.party, withCampaign] };
            const party = [...c.party];
            party[idx] = withCampaign;
            return { ...c, party };
          }),
        }));
        get().syncPartyToTape();
      },

      deletePartyMember: (id) => {
        const { activeCampaignId, getActiveCombat } = get();
        if (!activeCampaignId) return;
        const linked = getActiveCombat().combatants.filter(
          (c) => c.sourcePartyMemberId === id,
        );
        set((s) => ({
          campaigns: s.campaigns.map((c) =>
            c.id === activeCampaignId
              ? { ...c, party: c.party.filter((p) => p.id !== id) }
              : c,
          ),
        }));
        for (const c of linked) get().removeCombatant(c.id);
        get().pushLog('Removed party member', 'system');
        schedulePortraitGc();
      },

      upsertSessionNote: (note) => {
        const { activeCampaignId } = get();
        if (!activeCampaignId) return;
        set((s) => ({
          campaigns: s.campaigns.map((c) => {
            if (c.id !== activeCampaignId) return c;
            const notes = c.sessionNotes ?? [];
            const idx = notes.findIndex((n) => n.id === note.id);
            const sessionNotes =
              idx >= 0
                ? notes.map((n, i) => (i === idx ? note : n))
                : [...notes, note];
            return { ...c, sessionNotes };
          }),
        }));
      },

      deleteSessionNote: (id) => {
        const { activeCampaignId } = get();
        if (!activeCampaignId) return;
        set((s) => ({
          campaigns: s.campaigns.map((c) =>
            c.id === activeCampaignId
              ? {
                  ...c,
                  sessionNotes: (c.sessionNotes ?? []).filter((n) => n.id !== id),
                }
              : c,
          ),
        }));
      },

      createBlankPartyMember: (name) => {
        const campaign = get().getActiveCampaign();
        if (!campaign) return '';
        const member = blankPartyMember(campaign.id, {
          name,
          system: campaign.system,
        });
        get().upsertPartyMember(member);
        get().pushLog(`Added ${member.name} to party`, 'system');
        return member.id;
      },

      patchPartySheet: (id, patch) => {
        const campaign = get().getActiveCampaign();
        if (!campaign) return;
        const member = campaign.party.find((p) => p.id === id);
        if (!member) return;
        get().upsertPartyMember(applySheetPatch(member, patch));
      },

      patchPartyLive: (id, patch) => {
        const campaign = get().getActiveCampaign();
        if (!campaign) return;
        const member = campaign.party.find((p) => p.id === id);
        if (!member) return;
        const linked = combatantLinkedToParty(
          id,
          get().getActiveCombat().combatants,
        );
        if (
          linked &&
          (patch.currentHp !== undefined ||
            patch.tempHp !== undefined ||
            patch.heroPoints !== undefined)
        ) {
          get().updateCombatant(linked.id, {
            ...(patch.currentHp !== undefined
              ? {
                  hp: Math.max(
                    0,
                    Math.min(linked.maxHp, Math.floor(patch.currentHp)),
                  ),
                }
              : {}),
            ...(patch.tempHp !== undefined
              ? { tempHp: Math.max(0, Math.floor(patch.tempHp)) }
              : {}),
            ...(patch.heroPoints !== undefined
              ? { heroPoints: clampHeroPoints(patch.heroPoints) }
              : {}),
          });
          const rest: PartyLivePatch = { ...patch };
          delete rest.currentHp;
          delete rest.tempHp;
          if (
            rest.spellSlotsUsed !== undefined ||
            rest.focusPointsCurrent !== undefined ||
            rest.heroPoints !== undefined
          ) {
            get().upsertPartyMember(applyLivePatch(member, rest));
          }
          return;
        }
        get().upsertPartyMember(applyLivePatch(member, patch));
      },

      applyPartyHpAdjust: (id, kind, amount) => {
        const campaign = get().getActiveCampaign();
        if (!campaign) return;
        const member = campaign.party.find((p) => p.id === id);
        if (!member) return;
        const linked = combatantLinkedToParty(
          id,
          get().getActiveCombat().combatants,
        );
        if (linked) {
          if (kind === 'damage') get().applyDamage(linked.id, amount);
          else if (kind === 'heal') get().applyHealing(linked.id, amount);
          else get().setTempHp(linked.id, amount);
          return;
        }
        const next = adjustPartyLiveHp(member, kind, amount);
        get().upsertPartyMember(next);
        if (kind === 'damage') {
          get().pushLog(
            `${member.name} takes ${Math.floor(amount)} damage → ${next.currentHp}/${next.maxHp}`,
            'damage',
          );
        } else if (kind === 'heal') {
          get().pushLog(
            `${member.name} heals ${Math.floor(amount)} → ${next.currentHp}/${next.maxHp}`,
            'heal',
          );
        } else {
          get().pushLog(
            `${member.name} temp HP set to ${next.tempHp}`,
            'heal',
          );
        }
      },

      levelUpPartyMember: (id, input) => {
        const campaign = get().getActiveCampaign();
        if (!campaign) return;
        const member = campaign.party.find((p) => p.id === id);
        if (!member) return;
        const { member: next, proficiencyBonus, suggestSpellSlotUpdate } =
          applyLevelUp(member, input);
        get().upsertPartyMember(next);
        get().pushLog(
          `${next.name} → level ${next.level}` +
            ` (PB +${proficiencyBonus}` +
            (suggestSpellSlotUpdate ? '; update spell slots?' : '') +
            ')',
          'system',
        );
      },

      addPartyMemberToCombat: (id) => {
        const campaign = get().getActiveCampaign();
        if (!campaign) return;
        const member = campaign.party.find((p) => p.id === id);
        if (!member) return;
        if (isPartyMemberInCombat(id, get().getActiveCombat().combatants)) {
          get().pushToast(`${member.name} is already in combat`);
          return;
        }
        // Sending a benched PC to the fight is the DM saying they are back —
        // seating them while still benched would only bounce them off again.
        if (isBenched(member)) {
          get().setPartyMemberBenched(id, false);
          return;
        }
        get().addCombatant(partyMemberToCombatant(member));
      },

      addWholePartyToCombat: () => {
        const campaign = get().getActiveCampaign();
        if (!campaign || campaign.party.length === 0) return;
        if (activeParty(campaign.party).length === 0) {
          get().pushToast('Everyone is benched — bring someone back first');
          return;
        }
        const before = get().getActiveCombat().combatants.length;
        get().syncPartyToTape();
        const after = get().getActiveCombat().combatants.length;
        if (after === before) {
          get().pushToast('Whole party is already on the tracker');
          return;
        }
        get().pushLog(
          `Added ${after - before} party member${after - before === 1 ? '' : 's'} to the tracker`,
          'system',
        );
      },

      setPartyMemberBenched: (id, benched, opts) => {
        const { activeCampaignId, getActiveCampaign, getActiveCombat } = get();
        if (!activeCampaignId) return;
        const campaign = getActiveCampaign();
        const member = campaign?.party.find((p) => p.id === id);
        if (!member || isBenched(member) === benched) return;

        if (!benched) {
          // upsert syncs the tape, which seats them again at sheet HP.
          get().upsertPartyMember(unbenchPartyMember(member));
          get().pushLog(`${member.name} rejoins the party`, 'system');
          return;
        }

        const seated = combatantLinkedToParty(id, getActiveCombat().combatants);
        // Live HP lands on the sheet before the row leaves — a PC benched at
        // 7/40 comes back at 7/40, not topped up.
        get().upsertPartyMember(benchPartyMember(member, seated));
        set((s) => ({
          concentrationPrompts: s.concentrationPrompts.filter((p) => p.combatantId !== seated?.id),
          undoStack: seated
            ? s.undoStack.filter((u) => u.combatantId !== seated.id)
            : s.undoStack,
        }));
        get().pushLog(
          `${member.name} sits out — sheet kept under Players`,
          'system',
        );
        if (!opts?.silent) {
          get().pushToast(`${member.name} benched — sheet kept under Players`);
        }
      },
    }),
    {
      name: PERSIST_KEY,
      storage: batchedStorage as unknown as PersistStorage<Partial<AppState>>,
      partialize: (state) => ({
        campaigns: state.campaigns,
        activeCampaignId: state.activeCampaignId,
        encounters: state.encounters,
        combatByCampaign: state.combatByCampaign,
        settings: state.settings,
        undoStack: state.undoStack,
        cloudMeta: state.cloudMeta,
        /*
         * The session log survives a reload now. It is the DM's record of the
         * fight so far, and losing it to a tab eviction also lost any line
         * they had not yet promoted into Notes. Capped at 200 entries by
         * pushLog, and excluded from the cloud payload — it is per-device
         * narration, not campaign data.
         */
        log: state.log,
      }),
      merge: (persisted, current) => mergePersistedState(persisted, current),
    },
  ),
);

/**
 * Set while a cloud pull is replacing local state, so hydrating does not itself
 * count as a local edit.
 */
let suppressDirtyMark = false;

/**
 * In-memory edit counter. `dirtySince` only records the *first* change since a
 * sync, so it cannot tell a push that another edit landed while the upload was
 * in flight. This can — and it costs no storage write, because it only has to
 * be valid within one session (across reloads `dirtySince` carries the flag).
 */
let localEditSeq = 0;

export function currentEditSeq(): number {
  return localEditSeq;
}

/** True while this tab is adopting a save another tab wrote. */
let adoptingOtherTab = false;

export function adoptingOtherTabSave(): boolean {
  return adoptingOtherTab;
}

/**
 * Two tabs of the app on one device each held their own copy in memory and
 * each wrote the whole thing to the same localStorage key, so whichever tab
 * saved last silently erased the other's work — on disk, and then in the cloud.
 * Now a tab that sees another tab save adopts that save, so both converge.
 *
 * If this tab has its own save still batched, the two were edited at the same
 * moment: write ours now instead, and the other tab adopts it in turn. Either
 * way the tabs end up holding one copy rather than two diverging ones.
 *
 * Exported for tests; installed below for the browser.
 */
export function adoptOtherTabSave(event: Pick<StorageEvent, 'key' | 'newValue'>): void {
  if (event.key !== PERSIST_KEY || event.newValue == null) return;
  if (pendingSave) {
    flushPersist();
    return;
  }
  // Rehydrating with a synchronous storage applies inside this call, so the
  // flags below cover the state change. Not a local edit: no dirty stamp (the
  // other tab's cloudMeta comes with its save) and no cloud push from here.
  adoptingOtherTab = true;
  suppressDirtyMark = true;
  try {
    void useStore.persist.rehydrate();
  } finally {
    suppressDirtyMark = false;
    adoptingOtherTab = false;
  }
  // A push this tab already has in flight carried the old copy; make sure it
  // cannot mark the adopted state as synced.
  localEditSeq += 1;
  lastSaved = null;
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  window.addEventListener('storage', adoptOtherTabSave);
}

/**
 * Stamp the first change since the last cloud sync. Runs regardless of whether
 * Supabase is configured, so a DM who works offline for a week and then signs in
 * still has a truthful "this device has unsaved work" marker to conflict on.
 */
useStore.subscribe((state, prev) => {
  if (suppressDirtyMark) return;
  if (!persistChanged(state, prev)) return;
  localEditSeq += 1;
  if (state.cloudMeta.dirtySince != null) return;
  useStore.setState({
    cloudMeta: { ...state.cloudMeta, dirtySince: Date.now() },
  });
});

/**
 * Settings that describe this screen, not the campaign. The tablet facing the
 * players runs `sharedScreen`; the DM's laptop does not. A pull from another
 * device must not flip the player-facing tablet into the DM view.
 */
export function keepDeviceSettings(incoming: Settings, local: Settings): Settings {
  return {
    ...incoming,
    sharedScreen: local.sharedScreen,
    theme: local.theme,
    density: local.density,
  };
}

/**
 * Replace local state with a slice pulled from the cloud. `remoteUpdatedAt`
 * becomes the new sync baseline, so the very next mutation is what marks this
 * device dirty again — not the act of hydrating.
 */
export function applyPersistSlice(
  slice: PersistSlice,
  remoteUpdatedAt: string | null = null,
): void {
  const local = useStore.getState();
  const merged = mergePersistedState(slice, local);
  suppressDirtyMark = true;
  try {
    useStore.setState({
      campaigns: merged.campaigns,
      activeCampaignId: merged.activeCampaignId,
      encounters: merged.encounters,
      combatByCampaign: merged.combatByCampaign,
      settings: keepDeviceSettings(merged.settings, local.settings),
      undoStack: [],
      log: [],
      toasts: [],
      concentrationPrompts: [],
      initiativePromptOpen: false,
      cloudMeta: { dirtySince: null, lastSyncedAt: remoteUpdatedAt },
    });
  } finally {
    suppressDirtyMark = false;
  }
}

/**
 * Wipe this device back to a signed-out blank. Called by sign-out, after the
 * final push has landed.
 *
 * Campaigns belong to the account and signing in anywhere restores them, so a
 * signed-out device should not keep a copy it cannot reach through the UI. Only
 * the user's own data goes: the SRD catalogs stay, because they are a
 * per-device download that the next sign-in would otherwise have to re-fetch.
 */
export async function clearDeviceData(): Promise<void> {
  suppressDirtyMark = true;
  try {
    useStore.setState({
      campaigns: [],
      activeCampaignId: null,
      encounters: [],
      combatByCampaign: {},
      log: [],
      undoStack: [],
      toasts: [],
      concentrationPrompts: [],
      initiativePromptOpen: false,
      cloudMeta: { dirtySince: null, lastSyncedAt: null },
      storageBlocked: null,
      // Keep display preferences — theme and density are about this screen and
      // this room, not about whose account is signed in.
      settings: { ...useStore.getState().settings, sharedScreen: false },
    });
  } finally {
    suppressDirtyMark = false;
  }
  resetQuotaWarning();
  discardPendingPersist();
  try {
    localStorage.removeItem(PERSIST_KEY);
  } catch {
    /* nothing useful to do */
  }
  // Homebrew and portraits live in Dexie and are also account data. Imported
  // lazily so the store does not pull Dexie into its own module graph.
  const { clearUserOwnedTables } = await import('./lib/local-data');
  await clearUserOwnedTables();
}

export function waitForPersistHydration(): Promise<void> {
  return new Promise((resolve) => {
    if (useStore.persist.hasHydrated()) {
      resolve();
      return;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsub = useStore.persist.onFinishHydration(() => {
      if (timer != null) clearTimeout(timer);
      unsub();
      resolve();
    });
    // Hydration can finish between the hasHydrated() check and the subscribe.
    if (useStore.persist.hasHydrated()) {
      unsub();
      resolve();
      return;
    }
    timer = setTimeout(() => {
      unsub();
      resolve();
    }, 4000);
  });
}

/**
 * Reference-stable selectors for components.
 * Always prefer these over inline selectors that build objects or arrays.
 */
export const selectActiveCampaign = (s: AppState): Campaign | null =>
  s.campaigns.find((c) => c.id === s.activeCampaignId) ?? null;

export const selectActiveCombat = (s: AppState): CombatState =>
  s.activeCampaignId
    ? (s.combatByCampaign[s.activeCampaignId] ?? EMPTY_COMBAT)
    : EMPTY_COMBAT;

export const selectActiveCombatants = (s: AppState): Combatant[] =>
  selectActiveCombat(s).combatants;

export const selectActiveTrackers = (s: AppState): Tracker[] =>
  selectActiveCampaign(s)?.trackers ?? EMPTY_TRACKERS;
