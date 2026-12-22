import { draftToPartyMember, SAMPLE_PARTY_5E } from './onboarding';
import { activeParty } from './party';
import { blankClock, blankCounter } from './trackers';
import { blankVendor } from './vendors';
import { newId } from './uuid';
import { useStore } from '../store';
import { createCombatant, type StatBlock } from '../types';

function makeBugbearBlock(campaignId: string): StatBlock {
  return {
    id: newId(),
    system: 'dnd5e',
    origin: 'homebrew',
    campaignId,
    slug: 'bugbear-marauder',
    name: 'Bugbear Marauder',
    size: 'Medium',
    type: 'humanoid (goblinoid)',
    alignment: 'chaotic evil',
    ac: 16,
    acDesc: 'hide armor, shield',
    hpAvg: 27,
    hitDice: '5d8 + 5',
    speed: { walk: 30 },
    abilities: { str: 15, dex: 14, con: 13, int: 8, wis: 11, cha: 9 },
    saves: {},
    skills: { stealth: 6, survival: 2 },
    senses: 'darkvision 60 ft., passive Perception 10',
    languages: 'Common, Goblin',
    cr: '1',
    traits: [
      {
        name: 'Brute',
        desc: 'A melee weapon deals one extra die of its damage when the bugbear hits with it (included in the attack).',
      },
      {
        name: 'Surprise Attack',
        desc: 'If the bugbear surprises a creature and hits it with an attack during the first round of combat, the target takes an extra 7 (2d6) damage from the attack.',
      },
    ],
    actions: [
      {
        name: 'Morningstar',
        desc: 'Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 11 (2d8 + 2) piercing damage.',
        attackBonus: 4,
        damage: { expr: '2d8+2', type: 'piercing' },
      },
      {
        name: 'Javelin',
        desc: 'Melee or Ranged Weapon Attack: +4 to hit, reach 5 ft. or range 30/120 ft., one target. Hit: 9 (2d6 + 2) piercing damage in melee or 5 (1d6 + 2) piercing damage at range.',
        attackBonus: 4,
        damage: { expr: '1d6+2', type: 'piercing' },
      },
    ],
    bonusActions: [],
    reactions: [],
    legendaryActions: [],
    source: 'Preview Encounter',
  };
}

function makeGoblinBossBlock(campaignId: string): StatBlock {
  return {
    id: newId(),
    system: 'dnd5e',
    origin: 'homebrew',
    campaignId,
    slug: 'goblin-boss',
    name: 'Goblin Boss',
    size: 'Small',
    type: 'humanoid (goblinoid)',
    alignment: 'neutral evil',
    ac: 17,
    acDesc: 'chain shirt, shield',
    hpAvg: 21,
    hitDice: '6d6',
    speed: { walk: 30 },
    abilities: { str: 10, dex: 14, con: 10, int: 10, wis: 8, cha: 10 },
    saves: {},
    skills: { stealth: 6 },
    senses: 'darkvision 60 ft., passive Perception 9',
    languages: 'Common, Goblin',
    cr: '1',
    traits: [
      {
        name: 'Nimble Escape',
        desc: 'The goblin can take the Disengage or Hide action as a bonus action on each of its turns.',
      },
    ],
    actions: [
      {
        name: 'Multiattack',
        desc: 'The goblin makes two attacks with its Scimitar. The second attack has disadvantage.',
      },
      {
        name: 'Scimitar',
        desc: 'Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) slashing damage.',
        attackBonus: 4,
        damage: { expr: '1d6+2', type: 'slashing' },
      },
      {
        name: 'Javelin',
        desc: 'Melee or Ranged Weapon Attack: +2 to hit, reach 5 ft. or range 30/120 ft., one target. Hit: 3 (1d6) piercing damage.',
        attackBonus: 2,
        damage: { expr: '1d6', type: 'piercing' },
      },
    ],
    bonusActions: [],
    reactions: [
      {
        name: 'Redirect Attack',
        desc: 'When a creature the goblin can see targets it with an attack, the goblin chooses another goblin within 5 feet of it. The two goblins swap places, and the chosen goblin becomes the target instead.',
      },
    ],
    legendaryActions: [],
    source: 'Preview Encounter',
  };
}

function makeGoblinArcherBlock(campaignId: string): StatBlock {
  return {
    id: newId(),
    system: 'dnd5e',
    origin: 'homebrew',
    campaignId,
    slug: 'goblin-archer',
    name: 'Goblin Archer',
    size: 'Small',
    type: 'humanoid (goblinoid)',
    alignment: 'neutral evil',
    ac: 15,
    acDesc: 'leather armor, shield',
    hpAvg: 7,
    hitDice: '2d6',
    speed: { walk: 30 },
    abilities: { str: 8, dex: 14, con: 10, int: 10, wis: 8, cha: 8 },
    saves: {},
    skills: { stealth: 6 },
    senses: 'darkvision 60 ft., passive Perception 9',
    languages: 'Common, Goblin',
    cr: '1/4',
    traits: [
      {
        name: 'Nimble Escape',
        desc: 'The goblin can take the Disengage or Hide action as a bonus action on each of its turns.',
      },
    ],
    actions: [
      {
        name: 'Shortbow',
        desc: 'Ranged Weapon Attack: +4 to hit, range 80/320 ft., one target. Hit: 5 (1d6 + 2) piercing damage.',
        attackBonus: 4,
        damage: { expr: '1d6+2', type: 'piercing' },
      },
      {
        name: 'Scimitar',
        desc: 'Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) slashing damage.',
        attackBonus: 4,
        damage: { expr: '1d6+2', type: 'slashing' },
      },
    ],
    bonusActions: [],
    reactions: [],
    legendaryActions: [],
    source: 'Preview Encounter',
  };
}

const PREVIEW_CAMPAIGN_NAME = 'Shattered Crown (Preview)';

/**
 * Generates a live, playable D&D 5e test encounter with party, enemies,
 * conditions, trackers, NPCs, a merchant shop, and session notes so the DM
 * can immediately explore and test every part of the redesigned table.
 */
export function loadTestFight(opts: { createNewCampaign?: boolean } = {}): void {
  const store = useStore.getState();
  let campaignId = store.activeCampaignId;
  const activeCampaign = campaignId
    ? store.campaigns.find((c) => c.id === campaignId)
    : undefined;

  // Never inject 5e test stat blocks into a PF2e campaign — switch to or
  // create the dedicated 5e preview campaign instead.
  if (
    opts.createNewCampaign ||
    !activeCampaign ||
    activeCampaign.system !== 'dnd5e'
  ) {
    const existingPreview = !opts.createNewCampaign
      ? store.campaigns.find(
          (c) =>
            c.system === 'dnd5e' &&
            !c.archived &&
            c.name === PREVIEW_CAMPAIGN_NAME,
        )
      : undefined;
    if (existingPreview) {
      campaignId = existingPreview.id;
      store.setActiveCampaign(existingPreview.id);
    } else {
      campaignId = store.createCampaign(PREVIEW_CAMPAIGN_NAME, 'dnd5e');
    }
  }

  const campaign = useStore
    .getState()
    .campaigns.find((c) => c.id === campaignId);
  if (!campaign) return;
  const cid = campaign.id;

  // Ensure a 4-hero party exists when the campaign has no party members yet
  let party = campaign.party;
  if (party.length === 0) {
    for (const draft of SAMPLE_PARTY_5E) {
      const member = draftToPartyMember(cid, 'dnd5e', draft);
      useStore.getState().upsertPartyMember(member);
    }
    party =
      useStore.getState().campaigns.find((c) => c.id === cid)?.party ?? [];
  }

  // Seed sample NPCs if empty
  if (campaign.npcs.length === 0) {
    useStore.getState().upsertNpc({
      id: newId(),
      name: 'Captain Aldric Vance',
      kind: 'character',
      role: 'Watch Captain',
      faction: 'Silverwatch',
      location: 'Blackthorn Keep',
      voice: 'Gravelly, measured, taps his pommel when thinking',
      wants: 'Keep the northern trade road clear before winter',
      secret: 'Knows the goblin raiders are working for an ex-lieutenant',
      tags: ['ally', 'quest-giver', 'blackthorn'],
      notes: 'Offered 120 gp to recover the stolen supply wagon.',
    });
    useStore.getState().upsertNpc({
      id: newId(),
      name: 'Mara Ashleaf',
      kind: 'character',
      role: 'Herbalist & Apothecary',
      faction: 'Hearthstone Guild',
      location: 'Oakhaven',
      voice: 'Warm, quick-spoken, smells of dried sage',
      wants: 'Rare moonpetal moss from the ruined watchtower',
      tags: ['merchant', 'healer'],
      notes: 'Discounts healing potions by 10% for friends of the Watch.',
    });
  }

  // Seed sample shop if empty
  if ((campaign.vendors ?? []).length === 0) {
    const shop = blankVendor(cid, 'Hammer & Tongs');
    shop.trade = 'Blacksmith & Outfitter';
    shop.location = 'Oakhaven Square';
    shop.stock = [
      {
        id: newId(),
        name: 'Potion of Healing',
        priceCp: 5000,
        quantity: 4,
        category: 'Potions',
        notes: 'Restores 2d4 + 2 HP',
      },
      {
        id: newId(),
        name: 'Silvered Arrows (20)',
        priceCp: 10000,
        quantity: 2,
        category: 'Ammunition',
        notes: 'Bypasses resistance to nonmagical piercing',
      },
      {
        id: newId(),
        name: 'Healer’s Kit',
        priceCp: 500,
        quantity: 3,
        category: 'Gear',
        notes: '10 uses',
      },
      {
        id: newId(),
        name: 'Hempen Rope (50 ft.)',
        priceCp: 100,
        quantity: null,
        category: 'Gear',
        notes: 'Always in stock',
      },
    ];
    useStore.getState().upsertVendor(shop);
  }

  // Seed sample session note if empty
  if ((campaign.sessionNotes ?? []).length === 0) {
    const now = Date.now();
    useStore.getState().upsertSessionNote({
      id: newId(),
      sessionNumber: 1,
      title: 'Ambush at Blackthorn Ford',
      body:
        '• The wagon tracks split east toward the ruined tollhouse.\n' +
        '• Goblin scouts spotted the party crossing the stone bridge.\n' +
        '• Clue: The Goblin Boss carries a brass signet stamped with a cracked crown.',
      createdAt: now,
      updatedAt: now,
      pinned: true,
    });
  }

  // Seed sample trackers if empty
  const existingTrackers =
    useStore.getState().campaigns.find((c) => c.id === campaignId)?.trackers ??
    [];
  if (existingTrackers.length === 0) {
    useStore.getState().addTracker({
      ...blankClock('Goblin Reinforcements', 4),
      value: 2,
      scope: 'encounter',
      autoTick: 'round-end',
      color: '#d4a453',
    });
    useStore.getState().addTracker({
      ...blankCounter('Torchlight (min)'),
      value: 40,
      scope: 'campaign',
      autoTick: null,
    });
  }

  // Build combat roster: active (non-benched) party + 4 statted enemies
  const bugbearBlock = makeBugbearBlock(cid);
  const bossBlock = makeGoblinBossBlock(cid);
  const archerBlock = makeGoblinArcherBlock(cid);

  const tableParty = activeParty(party);
  const pcInits = [18, 15, 11, 20, 14, 10];
  const pcCombatants = tableParty.map((m, idx) => {
    const hp =
      idx === 0
        ? Math.max(1, m.maxHp - 6)
        : idx === 2
          ? Math.max(1, m.maxHp - 11)
          : m.maxHp;
    const tempHp = idx === 0 ? 5 : 0;

    // Keep Party drawer live HP/tempHp in exact sync with combatant state
    useStore.getState().upsertPartyMember({ ...m, currentHp: hp, tempHp });

    return createCombatant({
      name: m.name,
      kind: 'pc',
      sourcePartyMemberId: m.id,
      charClass: m.class,
      initiative: pcInits[idx] ?? 12,
      dex: m.dex,
      ac: m.ac,
      hp,
      maxHp: m.maxHp,
      tempHp,
      concentrating: idx === 2,
      conditions:
        idx === 0
          ? [{ name: 'Blessed', endsOnRound: 10 }]
          : idx === 3
            ? [{ name: 'Hidden' }]
            : [],
      spellSlots: structuredClone(m.spellSlots),
      notes: m.notes,
    });
  });

  const enemies = [
    createCombatant({
      name: 'Bugbear Marauder',
      kind: 'npc',
      groupKey: 'bugbear-marauder',
      initiative: 19,
      dex: 14,
      ac: 16,
      hp: 27,
      maxHp: 27,
      statBlock: bugbearBlock,
    }),
    createCombatant({
      name: 'Goblin Boss',
      kind: 'npc',
      groupKey: 'goblin-boss',
      initiative: 16,
      dex: 14,
      ac: 17,
      hp: 13,
      maxHp: 21,
      statBlock: bossBlock,
    }),
    createCombatant({
      name: 'Goblin Archer 1',
      kind: 'npc',
      groupKey: 'goblin-archer',
      initiative: 13,
      dex: 14,
      ac: 15,
      hp: 7,
      maxHp: 7,
      statBlock: archerBlock,
    }),
    createCombatant({
      name: 'Goblin Archer 2',
      kind: 'npc',
      groupKey: 'goblin-archer',
      initiative: 8,
      dex: 14,
      ac: 15,
      hp: 3,
      maxHp: 7,
      conditions: [{ name: 'Prone' }],
      statBlock: archerBlock,
    }),
  ];

  const sorted = [...pcCombatants, ...enemies].sort(
    (a, b) => (b.initiative ?? 0) - (a.initiative ?? 0),
  );

  // Put Bugbear Marauder on turn so ActionStrip is immediately showcased
  const bugbearIdx = sorted.findIndex((c) => c.name === 'Bugbear Marauder');

  useStore.setState((s) => ({
    combatByCampaign: {
      ...s.combatByCampaign,
      [cid]: {
        round: 2,
        turnIndex: bugbearIdx >= 0 ? bugbearIdx : 0,
        started: true,
        combatants: sorted,
        loot: [
          {
            id: newId(),
            text: 'Cracked Crown Brass Signet (25 gp)',
            kind: 'treasure',
            boss: true,
          },
          {
            id: newId(),
            text: '42 sp & 2 Potions of Healing',
            kind: 'item',
          },
        ],
        sourceEncounterName: 'Ambush at Blackthorn Ford',
      },
    },
    undoStack: [],
    concentrationPrompts: [],
    settings: {
      ...s.settings,
      onboardingComplete: true,
    },
  }));

  // Seed realistic session log lines (or note reload)
  const st = useStore.getState();
  const lead = tableParty[0]?.name ?? 'Kaelen';
  const caster = tableParty[2]?.name ?? 'Thorn';
  const scout = tableParty[3]?.name ?? 'Sable';
  if (st.log.length === 0) {
    st.pushLog('Combat started — Ambush at Blackthorn Ford (Round 1)', 'system');
    st.pushLog(`${scout} hits Goblin Boss for 8 piercing`, 'damage');
    st.pushLog(`${caster} casts Entangle — concentrating`, 'info');
    st.pushLog(`${lead} takes 6 slashing damage (+5 temp HP)`, 'damage');
    st.pushLog('Round 2 — Bugbear Marauder to act', 'turn');
  } else {
    st.pushLog('Loaded test fight — Ambush at Blackthorn Ford (Round 2)', 'system');
  }
}

/**
 * On first visit with zero saved campaigns, automatically populate the live
 * test fight so the preview opens directly into an active tabletop encounter.
 */
export function seedDemoFightIfEmpty(): boolean {
  const st = useStore.getState();
  if (st.campaigns.length > 0 || st.settings.onboardingComplete) {
    return false;
  }
  loadTestFight({ createNewCampaign: true });
  return true;
}

