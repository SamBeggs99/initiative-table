import { beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryStorage } from './test/setup';
import {
  discardPendingPersist,
  flushPersist,
  applyPersistSlice,
  mergePersistedState,
  currentEditSeq,
  getPersistSlice,
  resetQuotaWarning,
  useStore,
} from './store';
import { createCombatant, emptyCombatState } from './types';
import { blankVendor, blankVendorItem } from './lib/vendors';

/**
 * Session-lifecycle coverage. The pure libs are well tested individually; these
 * drive the store the way a fight does, because the failures that actually cost
 * a DM their session live in the wiring between those libs — HP write-back,
 * turn advance, and the sync bookkeeping that decides whether the cloud is
 * allowed to overwrite this device.
 */

function freshStore() {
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
  });
  // The reset itself changes persisted keys, which marks the device dirty.
  useStore.getState().markCloudSynced(null);
}

function seatCampaign(name = 'Solamento') {
  const id = useStore.getState().createCampaign(name);
  useStore.getState().setActiveCampaign(id);
  return id;
}

function addMonster(name: string, hp: number) {
  const c = createCombatant({ name, kind: 'npc', hp, maxHp: hp, ac: 13 });
  useStore.getState().addCombatant(c);
  return c.id;
}

const combat = () => useStore.getState().getActiveCombat();
const byName = (name: string) =>
  combat().combatants.find((c) => c.name === name);

beforeEach(() => {
  discardPendingPersist();
  memoryStorage.clear();
  memoryStorage.quotaAfterBytes = Number.POSITIVE_INFINITY;
  resetQuotaWarning();
  freshStore();
});

describe('a fight, start to finish', () => {
  it('seats the party, runs rounds, and writes HP back on end fight', () => {
    seatCampaign();
    const pcId = useStore.getState().createBlankPartyMember('Vera');
    // Sheet max and live HP are separate on purpose — raising max does not heal.
    useStore.getState().patchPartySheet(pcId, { maxHp: 30 });
    useStore.getState().patchPartyLive(pcId, { currentHp: 30 });
    useStore.getState().syncPartyToTape();

    const ogre = addMonster('Ogre', 59);
    useStore.getState().startCombat();

    expect(combat().started).toBe(true);
    expect(combat().round).toBe(1);

    useStore.getState().applyDamage(ogre, 12);
    expect(byName('Ogre')?.hp).toBe(47);

    // Round the tape until the round counter ticks.
    const count = combat().combatants.length;
    for (let i = 0; i < count; i++) useStore.getState().nextTurn();
    expect(combat().round).toBe(2);

    const pcRow = combat().combatants.find(
      (c) => c.sourcePartyMemberId === pcId,
    );
    expect(pcRow).toBeDefined();
    useStore.getState().applyDamage(pcRow!.id, 11);

    useStore.getState().endCombat();

    // Live HP lands on the sheet; sheet max is untouched.
    const member = useStore
      .getState()
      .getActiveCampaign()!
      .party.find((p) => p.id === pcId)!;
    expect(member.maxHp).toBe(30);
    expect(member.currentHp).toBe(19);

    // Party stays on the tape between fights, enemies do not.
    expect(byName('Ogre')).toBeUndefined();
    expect(
      combat().combatants.some((c) => c.sourcePartyMemberId === pcId),
    ).toBe(true);
    expect(combat().started).toBe(false);
  });

  it('undoes the last HP change without touching the rest of the tape', () => {
    seatCampaign();
    const a = addMonster('Goblin A', 7);
    const b = addMonster('Goblin B', 7);
    useStore.getState().applyDamage(a, 3);
    useStore.getState().applyDamage(b, 5);

    useStore.getState().undoLast();
    expect(byName('Goblin B')?.hp).toBe(7);
    expect(byName('Goblin A')?.hp).toBe(4);

    useStore.getState().undoLast();
    expect(byName('Goblin A')?.hp).toBe(7);
  });

  it('keeps a fight in progress out of another campaign', () => {
    const first = seatCampaign('Solamento');
    addMonster('Ogre', 59);
    const second = seatCampaign('Uldir');
    expect(combat().combatants).toHaveLength(0);

    useStore.getState().setActiveCampaign(first);
    expect(byName('Ogre')?.hp).toBe(59);
    expect(second).not.toBe(first);
  });

  it('clears the encounter without writing tape HP back to the sheet', () => {
    seatCampaign();
    const pcId = useStore.getState().createBlankPartyMember('Vera');
    useStore.getState().patchPartySheet(pcId, { maxHp: 30 });
    useStore.getState().syncPartyToTape();

    const sheetHp = () =>
      useStore
        .getState()
        .getActiveCampaign()!
        .party.find((p) => p.id === pcId)!.currentHp;
    const before = sheetHp();

    const row = combat().combatants.find((c) => c.sourcePartyMemberId === pcId)!;
    useStore.getState().applyDamage(row.id, 5);
    expect(combat().combatants.find((c) => c.id === row.id)!.hp).toBe(
      row.hp - 5,
    );

    // Clear is the "that didn't happen" exit — the tape is wiped and the sheet
    // must not inherit the damage, unlike End fight.
    useStore.getState().clearEncounter();
    expect(sheetHp()).toBe(before);
  });

  it('benches a PC mid-fight, keeps the sheet, and seats them again on return', () => {
    seatCampaign();
    const pcId = useStore.getState().createBlankPartyMember('Vera');
    useStore.getState().patchPartySheet(pcId, { maxHp: 30 });
    useStore.getState().patchPartyLive(pcId, { currentHp: 30 });
    const otherId = useStore.getState().createBlankPartyMember('Dain');
    useStore.getState().syncPartyToTape();
    addMonster('Ogre', 59);
    useStore.getState().startCombat();

    const row = combat().combatants.find((c) => c.sourcePartyMemberId === pcId)!;
    useStore.getState().applyDamage(row.id, 11);

    useStore.getState().setPartyMemberBenched(pcId, true);

    // Off the tape, still on the roster, holding the damage they took.
    expect(byName('Vera')).toBeUndefined();
    const sheet = () =>
      useStore.getState().getActiveCampaign()!.party.find((p) => p.id === pcId)!;
    expect(sheet().benched).toBe(true);
    expect(sheet().currentHp).toBe(19);
    expect(sheet().maxHp).toBe(30);
    expect(byName('Dain')).toBeDefined();

    // A sync must not quietly put them back.
    useStore.getState().syncPartyToTape();
    expect(byName('Vera')).toBeUndefined();

    useStore.getState().setPartyMemberBenched(pcId, false);
    expect(byName('Vera')?.hp).toBe(19);
    expect(sheet().benched).toBeUndefined();
    expect(otherId).not.toBe(pcId);
  });

  it('removing a PC row benches them rather than deleting the character', () => {
    seatCampaign();
    const pcId = useStore.getState().createBlankPartyMember('Vera');
    useStore.getState().syncPartyToTape();
    const row = combat().combatants.find((c) => c.sourcePartyMemberId === pcId)!;

    useStore.getState().removeCombatant(row.id);

    expect(byName('Vera')).toBeUndefined();
    const party = useStore.getState().getActiveCampaign()!.party;
    expect(party).toHaveLength(1);
    expect(party[0]!.benched).toBe(true);

    // "To combat" on a benched PC is the DM saying they are back.
    useStore.getState().addPartyMemberToCombat(pcId);
    expect(byName('Vera')).toBeDefined();
    expect(
      useStore.getState().getActiveCampaign()!.party[0]!.benched,
    ).toBeUndefined();
  });

  it('adds reinforcements mid-fight without re-asking the table for initiative', () => {
    seatCampaign();
    useStore.getState().createBlankPartyMember('Aria');
    useStore.getState().syncPartyToTape();
    const ogre = addMonster('Ogre', 59);
    useStore.getState().startCombat({
      [ogre]: 12,
      [combat().combatants.find((c) => c.name === 'Aria')!.id]: 19,
    });

    const before = combat().combatants.map((c) => [c.name, c.initiative]);
    const actor = combat().combatants[combat().turnIndex]!.name;

    // A wolf walks in with no count of its own.
    const wolf = addMonster('Wolf', 11);
    expect(byName('Wolf')?.initiative).toBeNull();
    // It waits at the bottom rather than cutting into the round.
    expect(combat().combatants.at(-1)!.name).toBe('Wolf');

    useStore.getState().seatArrivals({ [wolf]: 25 });

    // The wolf takes its place; nobody else was re-rolled or re-ordered.
    expect(combat().combatants.map((c) => c.name)).toEqual([
      'Wolf',
      'Aria',
      'Ogre',
    ]);
    for (const [name, init] of before) {
      expect(byName(name as string)?.initiative).toBe(init);
    }
    // And the turn did not hand on to the newcomer above it.
    expect(combat().combatants[combat().turnIndex]!.name).toBe(actor);
  });

  it('knocks out rather than kills, and revives back to 1 HP', () => {
    seatCampaign();
    const pcId = useStore.getState().createBlankPartyMember('Vera');
    useStore.getState().patchPartySheet(pcId, { maxHp: 30 });
    useStore.getState().patchPartyLive(pcId, { currentHp: 30 });
    useStore.getState().syncPartyToTape();
    const ogre = addMonster('Ogre', 20);

    useStore.getState().applyDamage(ogre, 25, { nonLethal: true });
    expect(byName('Ogre')?.hp).toBe(0);
    expect(byName('Ogre')?.unconscious).toBe(true);

    // Undo puts the knockout back as it was, not just the HP.
    useStore.getState().undoLast();
    expect(byName('Ogre')?.hp).toBe(20);
    expect(byName('Ogre')?.unconscious).toBeFalsy();

    // A hero dropped by a pulled punch is stable, so no death saves run.
    const row = combat().combatants.find((c) => c.sourcePartyMemberId === pcId)!;
    useStore.getState().applyDamage(row.id, 40, { nonLethal: true });
    expect(byName('Vera')?.hp).toBe(0);
    expect(byName('Vera')?.unconscious).toBe(true);
    useStore.getState().rollDeathSave(row.id);
    expect(byName('Vera')?.deathSaves).toEqual({ successes: 0, failures: 0 });

    useStore.getState().reviveCombatant(row.id);
    expect(byName('Vera')?.hp).toBe(1);
    expect(byName('Vera')?.unconscious).toBe(false);
  });

  it('a lethal blow on someone out cold finishes them', () => {
    seatCampaign();
    const ogre = addMonster('Ogre', 20);
    useStore.getState().applyDamage(ogre, 25, { nonLethal: true });
    expect(byName('Ogre')?.unconscious).toBe(true);

    useStore.getState().applyDamage(ogre, 5);
    expect(byName('Ogre')?.hp).toBe(0);
    expect(byName('Ogre')?.unconscious).toBe(false);

    useStore.getState().reviveCombatant(ogre, 4);
    expect(byName('Ogre')?.hp).toBe(4);
  });

  it('keeps the turn on the same combatant when someone else is benched', () => {
    seatCampaign();
    const first = useStore.getState().createBlankPartyMember('Aria');
    useStore.getState().createBlankPartyMember('Dain');
    useStore.getState().syncPartyToTape();
    addMonster('Ogre', 59);
    useStore.getState().startCombat();

    // Park the turn on someone after Aria, then bench Aria from above them.
    const order = combat().combatants.map((c) => c.name);
    const target = order[order.length - 1]!;
    while (combat().combatants[combat().turnIndex]!.name !== target) {
      useStore.getState().nextTurn();
    }

    useStore.getState().setPartyMemberBenched(first, true);
    expect(combat().combatants[combat().turnIndex]!.name).toBe(target);
  });
});

describe('sync bookkeeping', () => {
  it('marks the device dirty on the first campaign change and not before', () => {
    expect(useStore.getState().cloudMeta.dirtySince).toBeNull();
    seatCampaign();
    expect(useStore.getState().cloudMeta.dirtySince).not.toBeNull();
  });

  it('does not mark dirty for log or toast churn', () => {
    seatCampaign();
    useStore.getState().markCloudSynced('2026-01-01T00:00:00.000Z');
    expect(useStore.getState().cloudMeta.dirtySince).toBeNull();

    useStore.getState().pushLog('Ogre swings', 'info');
    useStore.getState().pushToast('rolled 14');
    expect(useStore.getState().cloudMeta.dirtySince).toBeNull();
  });

  it('advances the edit sequence per campaign change', () => {
    const before = currentEditSeq();
    seatCampaign();
    addMonster('Ogre', 59);
    expect(currentEditSeq()).toBeGreaterThan(before);
  });

  it('keeps the device dirty when an edit lands mid-upload', () => {
    seatCampaign();
    const seqAtPush = currentEditSeq();
    addMonster('Ogre', 59); // the edit that lands while the upload is in flight
    useStore.getState().markCloudSynced('2026-01-01T00:00:00.000Z', seqAtPush);
    expect(useStore.getState().cloudMeta.dirtySince).not.toBeNull();
  });

  it('clears dirty when the pushed payload was current', () => {
    seatCampaign();
    const seq = currentEditSeq();
    useStore.getState().markCloudSynced('2026-01-01T00:00:00.000Z', seq);
    expect(useStore.getState().cloudMeta.dirtySince).toBeNull();
  });

  it('does not treat a cloud pull as a local edit', () => {
    seatCampaign();
    const slice = getPersistSlice(useStore.getState());
    applyPersistSlice(slice, '2026-01-01T00:00:00.000Z');
    expect(useStore.getState().cloudMeta).toEqual({
      dirtySince: null,
      lastSyncedAt: '2026-01-01T00:00:00.000Z',
    });
  });

  it('never uploads the local sync markers', () => {
    seatCampaign();
    const slice = getPersistSlice(useStore.getState()) as Record<string, unknown>;
    expect(slice).not.toHaveProperty('cloudMeta');
  });
});

const tick = () => new Promise((r) => setTimeout(r, 0));

describe('autosave failure is loud, not fatal', () => {
  it('raises a persistent flag when localStorage refuses the write', async () => {
    seatCampaign();
    // Wall off storage, then make a change bigger than the wall.
    memoryStorage.quotaAfterBytes = 10;
    addMonster('Ogre', 59);
    flushPersist();

    // Flagged on a deferred tick: the flag is itself a store write, and writing
    // from inside a failing write would re-enter the storage adapter.
    await tick();
    expect(useStore.getState().storageBlocked).toBe('full');
  });

  it('does not throw out of a mutation when storage is full', () => {
    seatCampaign();
    memoryStorage.quotaAfterBytes = 10;
    // Zustand's persist propagates a storage error straight out of setState, so
    // an unguarded quota failure made *every* subsequent mutation throw — the
    // fight would stop working, not just stop saving.
    expect(() => addMonster('Ogre', 59)).not.toThrow();
    expect(() => useStore.getState().nextTurn()).not.toThrow();
    expect(() => flushPersist()).not.toThrow();
  });

  it('keeps the in-memory tape correct while storage is blocked', () => {
    seatCampaign();
    memoryStorage.quotaAfterBytes = 10;
    const id = addMonster('Ogre', 59);
    useStore.getState().applyDamage(id, 12);
    // The DM can still finish the fight and export; only the disk copy is stale.
    expect(byName('Ogre')?.hp).toBe(47);
  });

  it('lowers the flag once a write succeeds again', async () => {
    seatCampaign();
    memoryStorage.quotaAfterBytes = 10;
    addMonster('Ogre', 59);
    flushPersist();
    await tick();
    expect(useStore.getState().storageBlocked).toBe('full');

    memoryStorage.quotaAfterBytes = Number.POSITIVE_INFINITY;
    addMonster('Goblin', 7);
    flushPersist();
    await tick();
    expect(useStore.getState().storageBlocked).toBeNull();
  });
});

describe('autosave batching', () => {
  it('writes a burst of changes once, with the newest state', () => {
    seatCampaign();
    flushPersist();
    const spy = vi.spyOn(memoryStorage, 'setItem');
    const id = addMonster('Ogre', 59);
    for (let i = 0; i < 5; i++) useStore.getState().applyDamage(id, 1);
    expect(spy).not.toHaveBeenCalled();
    flushPersist();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(memoryStorage.getItem('initiative-table')).toContain('"hp":54');
    spy.mockRestore();
  });

  it('skips the write when nothing persisted changed', () => {
    seatCampaign();
    flushPersist();
    const spy = vi.spyOn(memoryStorage, 'setItem');
    useStore.getState().pushToast('Just a toast');
    flushPersist();
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe('emptyCombatState', () => {
  it('starts idle at round 1', () => {
    const s = emptyCombatState();
    expect(s.round).toBe(1);
    expect(s.started).toBe(false);
    expect(s.combatants).toHaveLength(0);
  });
});

describe('the clock walks past the dead', () => {
  it('skips a slain enemy but stops on a downed PC', () => {
    seatCampaign();
    const pcId = useStore.getState().createBlankPartyMember('Vera');
    useStore.getState().syncPartyToTape();

    // The ogre stays up, so it is the proof the clock still stops on the living.
    addMonster('Ogre', 20);
    const goblin = addMonster('Goblin', 7);
    useStore.getState().startCombat();

    // Drop the goblin and the hero.
    useStore.getState().applyDamage(goblin, 99);
    const pcRow = combat().combatants.find((c) => c.sourcePartyMemberId === pcId)!;
    useStore.getState().applyDamage(pcRow.id, 999);

    expect(byName('Goblin')!.hp).toBe(0);
    expect(combat().combatants.find((c) => c.id === pcRow.id)!.hp).toBe(0);

    // Walk a full lap and record who the clock stopped on.
    const visited: string[] = [];
    for (let i = 0; i < combat().combatants.length * 2; i++) {
      useStore.getState().nextTurn();
      visited.push(combat().combatants[combat().turnIndex]!.name);
    }

    // The corpse never gets a turn...
    expect(visited).not.toContain('Goblin');
    // ...but the dying hero does, because that is when death saves happen.
    expect(visited).toContain('Vera');
    expect(visited).toContain('Ogre');
  });

  it('still advances when the whole tape is down', () => {
    seatCampaign();
    const a = addMonster('Goblin A', 7);
    const bId = addMonster('Goblin B', 7);
    useStore.getState().startCombat();
    useStore.getState().applyDamage(a, 99);
    useStore.getState().applyDamage(bId, 99);

    // The loop guard: without it this spins forever rather than returning.
    const before = combat().turnIndex;
    useStore.getState().nextTurn();
    expect(combat().turnIndex).not.toBe(before);
    expect(combat().round).toBeGreaterThanOrEqual(1);
  });

  it('brings a healed enemy back into the order', () => {
    seatCampaign();
    useStore.getState().createBlankPartyMember('Vera');
    useStore.getState().syncPartyToTape();
    const ogreId = addMonster('Ogre', 20);
    useStore.getState().startCombat();

    useStore.getState().applyDamage(ogreId, 99);
    let visited: string[] = [];
    for (let i = 0; i < 4; i++) {
      useStore.getState().nextTurn();
      visited.push(combat().combatants[combat().turnIndex]!.name);
    }
    expect(visited).not.toContain('Ogre');

    useStore.getState().applyHealing(ogreId, 10);
    visited = [];
    for (let i = 0; i < 4; i++) {
      useStore.getState().nextTurn();
      visited.push(combat().combatants[combat().turnIndex]!.name);
    }
    expect(visited).toContain('Ogre');
  });
});

describe('hand-sorting the turn order', () => {
  /** Start a fight with explicit, descending initiative so slots are legible. */
  function tapeOf(entries: [name: string, init: number][]) {
    seatCampaign();
    const ids = entries.map(([name]) => addMonster(name, 10));
    const map: Record<string, number> = {};
    ids.forEach((id, i) => {
      map[id] = entries[i]![1];
    });
    useStore.getState().startCombat(map);
    return ids;
  }

  const names = () => combat().combatants.map((c) => c.name);

  it('moves a combatant to the slot it was dropped on', () => {
    const [, , goblin] = tapeOf([
      ['Ogre', 20],
      ['Wolf', 15],
      ['Goblin', 5],
    ]);
    useStore.getState().moveCombatant(goblin!, 1);
    expect(names()).toEqual(['Ogre', 'Goblin', 'Wolf']);
    // Renumbered only because 5 would have read out of order between 20 and 15,
    // and to a whole number because one fits the gap.
    expect(byName('Goblin')!.initiative).toBe(18);
  });

  it('leaves an initiative that already reads in order alone', () => {
    const [, , , scout] = tapeOf([
      ['Ogre', 20],
      ['Wolf', 15],
      ['Boar', 10],
      ['Scout', 12],
    ]);
    // 12 already belongs between 15 and 10, so the pill must not churn.
    useStore.getState().moveCombatant(scout!, 2);
    expect(names()).toEqual(['Ogre', 'Wolf', 'Scout', 'Boar']);
    expect(byName('Scout')!.initiative).toBe(12);
  });

  it('never hands the turn on — the clock follows the actor', () => {
    const [, , goblin] = tapeOf([
      ['Ogre', 20],
      ['Wolf', 15],
      ['Goblin', 5],
    ]);
    useStore.getState().nextTurn();
    expect(combat().combatants[combat().turnIndex]!.name).toBe('Wolf');

    useStore.getState().moveCombatant(goblin!, 0);
    expect(names()).toEqual(['Goblin', 'Ogre', 'Wolf']);
    expect(combat().combatants[combat().turnIndex]!.name).toBe('Wolf');
  });

  it('ignores a move that goes nowhere or names a stranger', () => {
    const [ogre] = tapeOf([
      ['Ogre', 20],
      ['Wolf', 15],
    ]);
    const before = combat().combatants;
    useStore.getState().moveCombatant(ogre!, 0);
    useStore.getState().moveCombatant('not-a-real-id', 1);
    expect(combat().combatants).toBe(before);
  });
});

describe('a mid-fight arrival', () => {
  it('slots in by initiative without re-sorting a hand-ordered tape', () => {
    seatCampaign();
    const ogre = addMonster('Ogre', 20);
    const wolf = addMonster('Wolf', 12);
    const boar = addMonster('Boar', 12);
    useStore.getState().startCombat({ [ogre]: 20, [wolf]: 12, [boar]: 12 });

    // Hand-place the boar above the wolf — they tie, so only row order says so.
    useStore.getState().moveCombatant(boar, 1);
    expect(combat().combatants.map((c) => c.name)).toEqual([
      'Ogre',
      'Boar',
      'Wolf',
    ]);

    const scout = createCombatant({
      name: 'Scout',
      kind: 'npc',
      hp: 8,
      maxHp: 8,
      ac: 13,
      initiative: 12,
    });
    useStore.getState().addCombatant(scout);

    // The arrival goes last among its equals; the hand-placed pair is untouched.
    expect(combat().combatants.map((c) => c.name)).toEqual([
      'Ogre',
      'Boar',
      'Wolf',
      'Scout',
    ]);
  });

  it('does not pass the turn when it lands above the current actor', () => {
    seatCampaign();
    const ogre = addMonster('Ogre', 20);
    const wolf = addMonster('Wolf', 5);
    useStore.getState().startCombat({ [ogre]: 20, [wolf]: 5 });
    useStore.getState().nextTurn();
    expect(combat().combatants[combat().turnIndex]!.name).toBe('Wolf');

    useStore.getState().addCombatant(
      createCombatant({
        name: 'Hawk',
        kind: 'npc',
        hp: 4,
        maxHp: 4,
        ac: 13,
        initiative: 25,
      }),
    );
    expect(combat().combatants[0]!.name).toBe('Hawk');
    expect(combat().combatants[combat().turnIndex]!.name).toBe('Wolf');
  });
});

describe('shops and the party ledger', () => {
  function openShop() {
    const campaignId = seatCampaign();
    const vendor = {
      ...blankVendor(campaignId, 'Hammer & Tongs'),
      stock: [
        { ...blankVendorItem('Longsword', 1500), id: 'i-sword', quantity: 2 },
      ],
    };
    useStore.getState().upsertVendor(vendor);
    return vendor;
  }

  const shelf = () =>
    useStore.getState().getActiveCampaign()!.vendors![0]!.stock[0]!;
  const ledger = () => useStore.getState().getActiveCampaign()!.ledger ?? [];

  it('takes stock off the shelf and records what the party paid', () => {
    const vendor = openShop();
    const pcId = useStore.getState().createBlankPartyMember('Vera');

    const result = useStore.getState().buyFromVendor({
      vendorId: vendor.id,
      itemId: 'i-sword',
      itemName: 'Longsword',
      unitCp: 1500,
      quantity: 1,
      buyer: { id: pcId, name: 'Vera' },
    });

    expect(result.ok).toBe(true);
    expect(shelf().quantity).toBe(1);
    expect(ledger()).toHaveLength(1);
    expect(ledger()[0]!.totalCp).toBe(1500);
    expect(ledger()[0]!.buyerId).toBe(pcId);
    expect(useStore.getState().log.at(-1)!.message).toContain('Vera bought');
  });

  it('refuses a sale the shelf cannot cover, and changes nothing', () => {
    const vendor = openShop();

    const result = useStore.getState().buyFromVendor({
      vendorId: vendor.id,
      itemId: 'i-sword',
      itemName: 'Longsword',
      unitCp: 1500,
      quantity: 5,
      buyer: { name: 'The party' },
    });

    expect(result.ok).toBe(false);
    expect(shelf().quantity).toBe(2);
    expect(ledger()).toHaveLength(0);
  });

  it('pays the party out and shelves what they sold', () => {
    const vendor = openShop();

    useStore.getState().sellToVendor({
      vendorId: vendor.id,
      itemName: 'Ogre-hide cloak',
      listCp: 2000,
      quantity: 1,
      seller: { name: 'The party' },
      restock: true,
    });

    const stock = useStore.getState().getActiveCampaign()!.vendors![0]!.stock;
    expect(stock).toHaveLength(2);
    expect(ledger()[0]!.kind).toBe('sell');
    // Half of list, the default buyback rate.
    expect(ledger()[0]!.totalCp).toBe(1000);
  });

  it('undoing a line puts the shelf and the totals back', () => {
    const vendor = openShop();
    useStore.getState().buyFromVendor({
      vendorId: vendor.id,
      itemId: 'i-sword',
      itemName: 'Longsword',
      unitCp: 1500,
      quantity: 2,
      buyer: { name: 'The party' },
    });
    expect(shelf().quantity).toBe(0);

    useStore.getState().undoLedgerEntry(ledger()[0]!.id);

    expect(shelf().quantity).toBe(2);
    expect(ledger()).toHaveLength(0);
  });

  it('keeps the spend history when a shop closes', () => {
    const vendor = openShop();
    useStore.getState().buyFromVendor({
      vendorId: vendor.id,
      itemId: 'i-sword',
      itemName: 'Longsword',
      unitCp: 1500,
      quantity: 1,
      buyer: { name: 'The party' },
    });

    useStore.getState().deleteVendor(vendor.id);

    expect(useStore.getState().getActiveCampaign()!.vendors).toHaveLength(0);
    expect(ledger()).toHaveLength(1);
    expect(ledger()[0]!.vendorName).toBe('Hammer & Tongs');
  });

  it('carries shops and the ledger through an export and re-import', () => {
    const vendor = openShop();
    useStore.getState().buyFromVendor({
      vendorId: vendor.id,
      itemId: 'i-sword',
      itemName: 'Longsword',
      unitCp: 1500,
      quantity: 1,
      buyer: { name: 'The party' },
    });

    const json = useStore.getState().exportActiveCampaignJson()!;
    const imported = useStore.getState().importCampaignJson(json);
    expect(imported.ok).toBe(true);
    if (!imported.ok) return;

    const copy = useStore.getState().campaigns.find((c) => c.id === imported.id)!;
    expect(copy.vendors).toHaveLength(1);
    expect(copy.ledger).toHaveLength(1);
    // Re-keyed, and the ledger line still points at the shop it came from.
    expect(copy.vendors![0]!.id).not.toBe(vendor.id);
    expect(copy.ledger![0]!.vendorId).toBe(copy.vendors![0]!.id);
    expect(copy.ledger![0]!.itemId).toBe(copy.vendors![0]!.stock[0]!.id);
  });
});

describe('battery regressions', () => {
  it('passes the turn properly when the active, last-in-order combatant is removed', () => {
    seatCampaign();
    addMonster('A', 10);
    addMonster('B', 10);
    const c = addMonster('C', 10);
    useStore.getState().startCombat({ [combat().combatants[0]!.id]: 20, [combat().combatants[1]!.id]: 15, [c]: 10 });
    useStore.getState().nextTurn();
    useStore.getState().nextTurn();
    expect(combat().combatants[combat().turnIndex]!.id).toBe(c);
    expect(combat().round).toBe(1);

    useStore.getState().removeCombatant(c);
    expect(combat().combatants).toHaveLength(2);
    expect(combat().turnIndex).toBe(0);
    expect(combat().round).toBe(2);
  });

  it('ends conditions timed to a combatant who leaves the fight', () => {
    seatCampaign();
    const a = addMonster('A', 10);
    const b = addMonster('B', 10);
    useStore.getState().addCondition(b, { name: 'Frightened', endsOnCombatantId: a });
    useStore.getState().removeCombatant(a);
    expect(byName('B')!.conditions).toEqual([]);
  });

  it('sorts a lair after anyone it ties with', () => {
    seatCampaign();
    const z = createCombatant({ name: 'Zombie', kind: 'npc', hp: 22, maxHp: 22, dex: 6, initiative: 20 });
    useStore.getState().addCombatant(z);
    useStore.getState().addLairAction();
    const lair = combat().combatants.find((c) => c.kind === 'lair')!;
    useStore.getState().updateCombatant(lair.id, { initiative: 20 });
    useStore.getState().sortByInitiative();
    expect(combat().combatants.map((c) => c.name)).toEqual(['Zombie', 'Lair']);
  });

  it('does not roll death saves for the dead or the stable', () => {
    seatCampaign();
    const pc = createCombatant({ name: 'Vera', kind: 'pc', hp: 0, maxHp: 10 });
    useStore.getState().addCombatant({ ...pc, deathSaves: { successes: 0, failures: 3 } });
    for (let i = 0; i < 40; i++) useStore.getState().rollDeathSave(pc.id);
    expect(byName('Vera')).toMatchObject({ hp: 0, deathSaves: { successes: 0, failures: 3 } });
  });

  it('drops concentration at 0 HP without asking for a save', () => {
    seatCampaign();
    const m = createCombatant({ name: 'Mage', kind: 'npc', hp: 9, maxHp: 9, concentrating: true });
    useStore.getState().addCombatant(m);
    useStore.getState().applyDamage(m.id, 50);
    expect(byName('Mage')!.concentrating).toBe(false);
    expect(useStore.getState().concentrationPrompts).toEqual([]);
  });

  it('tallies a death save failure when a dying 5e PC is hit', () => {
    seatCampaign();
    const pc = createCombatant({ name: 'Vera', kind: 'pc', hp: 0, maxHp: 10 });
    useStore.getState().addCombatant(pc);
    useStore.getState().applyDamage(pc.id, 2);
    expect(byName('Vera')!.deathSaves.failures).toBe(1);
  });

  it('loads a save with a null fight entry instead of crashing', () => {
    const merged = mergePersistedState(
      { combatByCampaign: { x: null } },
      useStore.getState(),
    );
    expect(merged.combatByCampaign.x!.combatants).toEqual([]);
  });
});

describe('PF2e dying and wounded at the table', () => {
  const seatPf2e = () => {
    const id = useStore.getState().createCampaign('Abomination Vaults', 'pf2e');
    useStore.getState().setActiveCampaign(id);
    return id;
  };
  const addPc = (patch: Partial<ReturnType<typeof createCombatant>> = {}) => {
    const c = { ...createCombatant({ name: 'Ezren', kind: 'pc', hp: 20, maxHp: 20 }), ...patch };
    useStore.getState().addCombatant(c);
    return c.id;
  };

  it('drops to Dying 1 + Wounded, and healing trades Dying for Wounded', () => {
    seatPf2e();
    const id = addPc({ wounded: 1 });
    useStore.getState().applyDamage(id, 25);
    expect(byName('Ezren')).toMatchObject({ hp: 0, dying: 2, wounded: 1 });
    expect(byName('Ezren')!.deathSaves.failures).toBe(0);

    useStore.getState().applyDamage(id, 2);
    expect(byName('Ezren')!.dying).toBe(3);

    useStore.getState().applyHealing(id, 8);
    expect(byName('Ezren')).toMatchObject({ hp: 8, dying: 0, wounded: 2 });
  });

  it('undo puts Dying and Wounded back with the HP', () => {
    seatPf2e();
    const id = addPc();
    useStore.getState().applyDamage(id, 25);
    expect(byName('Ezren')!.dying).toBe(1);
    useStore.getState().undoLast();
    expect(byName('Ezren')).toMatchObject({ hp: 20, dying: 0 });
  });

  it('the death-save shortcut rolls a recovery check instead', () => {
    seatPf2e();
    const id = addPc({ hp: 0, dying: 2 });
    const spy = vi.spyOn(Math, 'random').mockReturnValue(0.99); // natural 20
    try {
      useStore.getState().rollDeathSave(id);
    } finally {
      spy.mockRestore();
    }
    expect(byName('Ezren')).toMatchObject({ dying: 0, wounded: 1 });
    expect(byName('Ezren')!.deathSaves).toEqual({ successes: 0, failures: 0 });
  });

  it('does not roll a recovery check for the stable or the dead', () => {
    seatPf2e();
    addPc({ hp: 0, dying: 0, wounded: 1 });
    const dead = { ...createCombatant({ name: 'Merisiel', kind: 'pc', hp: 0, maxHp: 20 }), dying: 4 };
    useStore.getState().addCombatant(dead);
    for (let i = 0; i < 20; i++) {
      useStore.getState().rollRecoveryCheck(byName('Ezren')!.id);
      useStore.getState().rollRecoveryCheck(dead.id);
    }
    expect(byName('Ezren')).toMatchObject({ dying: 0, wounded: 1 });
    expect(byName('Merisiel')!.dying).toBe(4);
  });

  it('clamps the steppers to 0 and the death threshold', () => {
    seatPf2e();
    const id = addPc({ hp: 0, conditions: [{ name: 'Doomed', value: 2 }] });
    useStore.getState().setDyingWounded(id, { dying: 9, wounded: -3 });
    expect(byName('Ezren')).toMatchObject({ dying: 2, wounded: 0 });
  });

  it('stores a valued condition with its value and ticks only Frightened', () => {
    seatPf2e();
    const id = addPc();
    useStore.getState().addCondition(id, { name: 'Frightened', value: 2 });
    useStore.getState().addCondition(id, { name: 'Clumsy', value: 1 });
    useStore.getState().startCombat();
    useStore.getState().nextTurn();
    expect(byName('Ezren')!.conditions).toEqual([
      { name: 'Frightened', value: 1 },
      { name: 'Clumsy', value: 1 },
    ]);
  });
});

describe('concentration checks', () => {
  it('queues one check per caster instead of keeping only the last', () => {
    seatCampaign();
    const a = createCombatant({ name: 'Mage', kind: 'npc', hp: 100, maxHp: 100, concentrating: true });
    const b = createCombatant({ name: 'Priest', kind: 'npc', hp: 40, maxHp: 40, concentrating: true });
    useStore.getState().addCombatant(a);
    useStore.getState().addCombatant(b);
    useStore.getState().applyDamage(a.id, 24);
    useStore.getState().applyDamage(b.id, 8);
    expect(useStore.getState().concentrationPrompts.map((p) => [p.name, p.dc])).toEqual([
      ['Mage', 12],
      ['Priest', 10],
    ]);

    // A second hit on the same caster replaces their pending check.
    useStore.getState().applyDamage(a.id, 30);
    expect(useStore.getState().concentrationPrompts.map((p) => p.name)).toEqual(['Priest', 'Mage']);

    useStore.getState().dropConcentration();
    expect(byName('Priest')!.concentrating).toBe(false);
    expect(useStore.getState().concentrationPrompts.map((p) => p.name)).toEqual(['Mage']);
    useStore.getState().clearConcentrationPrompt();
    expect(useStore.getState().concentrationPrompts).toEqual([]);
  });
});
