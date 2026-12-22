import { describe, expect, it } from 'vitest';
import {
  combatRowScale,
  computeCombatHudSummary,
  threatBadgeTone,
} from './combat-hud';
import { createCombatant, type PartyMember, type StatBlock } from '../types';

function makeParty(count: number, level: number): PartyMember[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `pc-${i}`,
    campaignId: 'c1',
    name: `Hero ${i + 1}`,
    playerName: '',
    ancestry: 'Human',
    class: 'Fighter',
    level,
    ac: 16,
    maxHp: 28,
    currentHp: 28,
    tempHp: 0,
    dex: 12,
    passivePerception: 12,
    passiveInvestigation: 10,
    spellSlots: {},
    notes: '',
    levelLog: [],
  }));
}

function makeEnemyBlock(cr: string, level?: number): StatBlock {
  return {
    id: 'sb-e',
    system: level != null ? 'pf2e' : 'dnd5e',
    origin: 'homebrew',
    slug: 'foe',
    name: 'Foe',
    size: 'Medium',
    type: 'humanoid',
    alignment: 'neutral',
    ac: 15,
    hpAvg: 20,
    hitDice: '3d8+6',
    speed: { walk: 30 },
    abilities: { str: 12, dex: 12, con: 12, int: 10, wis: 10, cha: 10 },
    saves: {},
    skills: {},
    senses: '',
    languages: '',
    cr,
    pf2e:
      level != null
        ? {
            level,
            perception: 8,
            fortitude: 9,
            reflex: 7,
            will: 6,
            traits: [],
            actionCosts: {},
          }
        : undefined,
    traits: [],
    actions: [],
    bonusActions: [],
    reactions: [],
    legendaryActions: [],
    source: 'Test',
  };
}

describe('computeCombatHudSummary', () => {
  it('tracks standing PCs, living foes, and 5e threat tier', () => {
    const party = makeParty(4, 3);
    const combatants = [
      createCombatant({ name: 'Hero 1', kind: 'pc', hp: 20, maxHp: 28 }),
      createCombatant({ name: 'Hero 2', kind: 'pc', hp: 0, maxHp: 28 }),
      createCombatant({
        name: 'Bugbear',
        kind: 'npc',
        hp: 27,
        maxHp: 27,
        statBlock: makeEnemyBlock('1'),
      }),
      createCombatant({
        name: 'Goblin 1',
        kind: 'npc',
        hp: 7,
        maxHp: 7,
        statBlock: makeEnemyBlock('1/4'),
      }),
      createCombatant({
        name: 'Goblin 2',
        kind: 'npc',
        hp: 0,
        maxHp: 7,
        statBlock: makeEnemyBlock('1/4'),
      }),
    ];

    const hud = computeCombatHudSummary({
      system: 'dnd5e',
      combatants,
      party,
    });
    expect(hud.totalPcs).toBe(2);
    expect(hud.standingPcs).toBe(1);
    expect(hud.downedPcs).toBe(1);
    expect(hud.totalEnemies).toBe(3);
    expect(hud.livingEnemies).toBe(2);
    expect(hud.remainingDifficulty).not.toBeNull();
    expect(hud.initialDifficulty).not.toBeNull();
    expect(hud.initialDifficulty!.adjustedXp).toBeGreaterThan(
      hud.remainingDifficulty!.adjustedXp,
    );
  });

  it('computes PF2e encounter threat tiers and returns styled badge tones', () => {
    const party = makeParty(4, 3);
    const combatants = [
      createCombatant({
        name: 'Ogre',
        kind: 'npc',
        hp: 50,
        maxHp: 50,
        statBlock: makeEnemyBlock('3', 5),
      }),
    ];
    const hud = computeCombatHudSummary({
      system: 'pf2e',
      combatants,
      party,
    });
    expect(hud.remainingDifficulty?.tier).toBe('moderate');
    expect(threatBadgeTone('deadly')).toContain('text-damage');
    expect(threatBadgeTone('extreme')).toContain('text-damage');
    expect(threatBadgeTone('hard')).toContain('text-amber');
    expect(threatBadgeTone('moderate')).toContain('text-accent');
    expect(threatBadgeTone('easy')).toContain('text-heal');
  });

  it('scales combat rows smoothly based on combatant count', () => {
    expect(combatRowScale(2)).toBe('hero');
    expect(combatRowScale(4)).toBe('hero');
    expect(combatRowScale(5)).toBe('spacious');
    expect(combatRowScale(8)).toBe('balanced');
    expect(combatRowScale(10)).toBe('dense');
    expect(combatRowScale(14)).toBe('dense');
  });
});
