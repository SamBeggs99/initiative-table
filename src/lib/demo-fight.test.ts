import { beforeEach, describe, expect, it } from 'vitest';
import { selectActiveCampaign, selectActiveCombat, useStore } from '../store';
import { loadTestFight, seedDemoFightIfEmpty } from './demo-fight';

function resetStore() {
  useStore.setState({
    campaigns: [],
    activeCampaignId: null,
    combatByCampaign: {},
    log: [],
    undoStack: [],
    toasts: [],
    concentrationPrompts: [],
    settings: {
      hpRollMode: 'average',
      initiativeMode: 'group',
      hideHpByDefault: false,
      sharedScreen: false,
      density: 'comfortable',
      theme: 'night',
      onboardingComplete: false,
    },
  });
}

describe('demo-fight QE battery', () => {
  beforeEach(() => {
    resetStore();
  });

  it('seeds a complete, synchronized Round 2 test encounter on empty launch', () => {
    expect(seedDemoFightIfEmpty()).toBe(true);

    const state = useStore.getState();
    const campaign = selectActiveCampaign(state);
    const combat = selectActiveCombat(state);

    expect(campaign).toBeDefined();
    expect(campaign?.system).toBe('dnd5e');
    expect(campaign?.party.length).toBe(4);
    expect(campaign?.npcs.length).toBe(2);
    expect(campaign?.vendors?.length).toBe(1);
    expect(campaign?.sessionNotes?.length).toBe(1);
    expect(campaign?.trackers?.length).toBe(2);

    expect(combat.started).toBe(true);
    expect(combat.round).toBe(2);
    expect(combat.combatants.length).toBe(8);
    expect(combat.combatants[combat.turnIndex]?.name).toBe('Bugbear Marauder');
    expect(combat.loot.length).toBe(2);

    // Every PC combatant HP & tempHp must stay synchronized with the Party roster
    for (const pc of combat.combatants.filter((c) => c.kind === 'pc')) {
      const sheet = campaign?.party.find((m) => m.id === pc.sourcePartyMemberId);
      expect(sheet).toBeDefined();
      expect(sheet?.currentHp).toBe(pc.hp);
      expect(sheet?.tempHp).toBe(pc.tempHp);
    }

    // Second call is idempotent
    expect(seedDemoFightIfEmpty()).toBe(false);
  });

  it('never corrupts an active PF2e campaign when loading the 5e test fight', () => {
    const pfId = useStore.getState().createCampaign('Abomination Vaults', 'pf2e');
    expect(selectActiveCampaign(useStore.getState())?.system).toBe('pf2e');

    loadTestFight();

    const state = useStore.getState();
    const active = selectActiveCampaign(state);
    expect(active?.id).not.toBe(pfId);
    expect(active?.system).toBe('dnd5e');
    expect(state.campaigns.find((c) => c.id === pfId)?.system).toBe('pf2e');
    expect(state.combatByCampaign[pfId]?.combatants.length ?? 0).toBe(0);
  });

  it('respects benched party members and resets stale undo/concentration state on reload', () => {
    loadTestFight({ createNewCampaign: true });

    const campaign = selectActiveCampaign(useStore.getState())!;
    const benched = campaign.party[1]!;
    useStore.getState().setPartyMemberBenched(benched.id, true);

    // Trigger concentration prompt & undo entry on Thorn
    const thorn = selectActiveCombat(useStore.getState()).combatants.find(
      (c) => c.concentrating,
    )!;
    useStore.getState().applyDamage(thorn.id, 4, { type: 'slashing' });
    expect(useStore.getState().undoStack.length).toBeGreaterThan(0);
    expect(useStore.getState().concentrationPrompts.length).toBeGreaterThan(0);

    // Reloading the test fight clears stale undo/concentration state and excludes benched PCs
    loadTestFight();
    const after = useStore.getState();
    expect(after.undoStack).toHaveLength(0);
    expect(after.concentrationPrompts).toHaveLength(0);
    expect(
      selectActiveCombat(after).combatants.some(
        (c) => c.sourcePartyMemberId === benched.id,
      ),
    ).toBe(false);
  });

  it('runs full combat loop cleanly: damage, temp soak, undo, turn rollover, clock tick, and loot award', () => {
    loadTestFight({ createNewCampaign: true });

    // 1. Temp HP soak + damage on Kaelen (starts 22/28 +5 temp)
    const kaelen = selectActiveCombat(useStore.getState()).combatants.find(
      (c) => c.name === 'Kaelen',
    )!;
    expect(kaelen.tempHp).toBe(5);
    useStore.getState().applyDamage(kaelen.id, 7, { type: 'piercing' });
    const afterHit = selectActiveCombat(useStore.getState()).combatants.find(
      (c) => c.id === kaelen.id,
    )!;
    expect(afterHit.tempHp).toBe(0);
    expect(afterHit.hp).toBe(kaelen.hp - 2);

    // 2. Undo restores both HP and temp HP cleanly
    useStore.getState().undoLast();
    const afterUndo = selectActiveCombat(useStore.getState()).combatants.find(
      (c) => c.id === kaelen.id,
    )!;
    expect(afterUndo.hp).toBe(kaelen.hp);
    expect(afterUndo.tempHp).toBe(5);

    // 3. Advancing through a full round increments round & ticks encounter clock
    const count = selectActiveCombat(useStore.getState()).combatants.length;
    for (let i = 0; i < count; i++) {
      useStore.getState().nextTurn();
    }
    expect(selectActiveCombat(useStore.getState()).round).toBe(3);
    const clock = selectActiveCampaign(useStore.getState())?.trackers?.find(
      (t) => t.name === 'Goblin Reinforcements',
    );
    expect(clock?.value).toBe(3);

    // 4. Awarding all loot marks pending items awarded and appends to session notes
    useStore.getState().awardAllLoot();
    const combatAfterLoot = selectActiveCombat(useStore.getState());
    expect(combatAfterLoot.loot.every((l) => l.awarded)).toBe(true);
  });
});
