import { describe, expect, it } from 'vitest';
import {
  combatantRole,
  applyResistance,
  damageAfterSave,
  duplicateCombatant,
  duplicateName,
  fillMissingInitiatives,
  foldLegendaryResistance,
  hpBarTone,
  parseDamageField,
  resolveDeathSave,
  resolveHpField,
  rollRecharge,
  resistanceTier,
  abilityModFromCombatant,
  initiativeModFromCombatant,
  rollAbilitySave,
  saveModFromCombatant,
  withMaxHp,
} from './combat';
import { createCombatant, type StatBlock } from '../types';
import { getSystemAdapter } from '../systems';

describe('combatantRole', () => {
  it('classifies pc, lair, roster npc, and bestiary monster', () => {
    expect(combatantRole(createCombatant({ name: 'Aria', kind: 'pc' }))).toBe('pc');
    expect(combatantRole(createCombatant({ name: 'Lair', kind: 'lair' }))).toBe(
      'lair',
    );
    expect(
      combatantRole(
        createCombatant({ name: 'Ireena', kind: 'npc', sourceNpcId: 'n1' }),
      ),
    ).toBe('npc');
    expect(combatantRole(createCombatant({ name: 'Goblin', kind: 'npc' }))).toBe(
      'monster',
    );
  });
});

describe('fillMissingInitiatives', () => {
  const dnd5e = getSystemAdapter('dnd5e');
  const pf2e = getSystemAdapter('pf2e');

  it('keeps initiatives the DM already entered', () => {
    const c = createCombatant({ name: 'Kael', kind: 'pc', initiative: 17 });
    expect(fillMissingInitiatives([c], 'each', dnd5e)[0].initiative).toBe(17);
    expect(fillMissingInitiatives([c], 'blank', dnd5e)[0].initiative).toBe(17);
  });

  it('rolls PF2e initiative as d20 + Dex too, not a static Perception score', () => {
    const c = createCombatant({ name: 'Amiri', kind: 'pc', dex: 14, perception: 9 });
    const init = fillMissingInitiatives([c], 'each', pf2e)[0].initiative!;
    expect(init).toBeGreaterThanOrEqual(3);
    expect(init).toBeLessThanOrEqual(22);
  });

  it('shares one roll across the batch in group mode, for PF2e too', () => {
    const a = createCombatant({ name: 'Goblin A', kind: 'npc', dex: 14 });
    const b = createCombatant({ name: 'Goblin B', kind: 'npc', dex: 10 });
    const [ra, rb] = fillMissingInitiatives([a, b], 'group', pf2e);
    expect(ra.initiative! - rb.initiative!).toBe(2);
  });
});

describe('hpBarTone', () => {
  it('bands green above half, amber to a quarter, red below', () => {
    expect(hpBarTone({ hp: 20, maxHp: 20 })).toBe('green');
    expect(hpBarTone({ hp: 11, maxHp: 20 })).toBe('green');
    expect(hpBarTone({ hp: 10, maxHp: 20 })).toBe('amber');
    expect(hpBarTone({ hp: 6, maxHp: 20 })).toBe('amber');
    expect(hpBarTone({ hp: 5, maxHp: 20 })).toBe('red');
    expect(hpBarTone({ hp: 0, maxHp: 20 })).toBe('empty');
  });
});

describe('parseDamageField', () => {
  it('parses damage, heal, and temp prefixes', () => {
    expect(parseDamageField('14')).toEqual({ kind: 'damage', amount: 14 });
    expect(parseDamageField('-12')).toEqual({ kind: 'damage', amount: 12 });
    expect(parseDamageField('- 8')).toEqual({ kind: 'damage', amount: 8 });
    expect(parseDamageField('t8')).toEqual({ kind: 'temp', amount: 8, tempOp: 'set' });
    expect(parseDamageField('t 8')).toEqual({ kind: 'temp', amount: 8, tempOp: 'set' });
    expect(parseDamageField('*5')).toEqual({ kind: 'temp', amount: 5, tempOp: 'add' });
    expect(parseDamageField('* 5')).toEqual({ kind: 'temp', amount: 5, tempOp: 'add' });
    expect(parseDamageField('h12')).toEqual({ kind: 'heal', amount: 12 });
    expect(parseDamageField('+5')).toEqual({ kind: 'heal', amount: 5 });
    expect(parseDamageField('+ 4')).toEqual({ kind: 'heal', amount: 4 });
  });
});

describe('resolveHpField', () => {
  it('keeps numeric prefixes and rolls a dice expression as damage', () => {
    expect(resolveHpField('14')).toEqual({ kind: 'damage', amount: 14 });
    expect(resolveHpField('-12')).toEqual({ kind: 'damage', amount: 12 });
    expect(resolveHpField('+8')).toEqual({ kind: 'heal', amount: 8 });
    expect(resolveHpField('h8')).toEqual({ kind: 'heal', amount: 8 });
    const rolled = resolveHpField('2d1+3');
    expect(rolled).toMatchObject({ kind: 'damage', amount: 5 });
    expect(rolled?.detail).toMatch(/2d1/);
    expect(resolveHpField('-2d1+3')).toMatchObject({
      kind: 'damage',
      amount: 5,
    });
    expect(resolveHpField('+2d1+3')).toMatchObject({
      kind: 'heal',
      amount: 5,
    });
  });

  it('reads a trailing damage type', () => {
    expect(resolveHpField('12 fire')).toEqual({
      kind: 'damage',
      amount: 12,
      type: 'fire',
    });
    expect(resolveHpField('-8 fire')).toEqual({
      kind: 'damage',
      amount: 8,
      type: 'fire',
    });
    expect(resolveHpField('2d1+3 slashing')).toMatchObject({
      kind: 'damage',
      amount: 5,
      type: 'slashing',
    });
    expect(resolveHpField('h2d1+3')).toMatchObject({
      kind: 'heal',
      amount: 5,
    });
    expect(resolveHpField('*5')).toEqual({
      kind: 'temp',
      amount: 5,
      tempOp: 'add',
    });
    expect(resolveHpField('*2d1+3')).toMatchObject({
      kind: 'temp',
      amount: 5,
      tempOp: 'add',
    });
  });
});

describe('resolveDeathSave', () => {
  it('handles nat 20, nat 1, and normal outcomes', () => {
    expect(resolveDeathSave({ successes: 0, failures: 0 }, 20)).toEqual({
      kind: 'revive',
      hp: 1,
      successes: 0,
      failures: 0,
    });
    expect(resolveDeathSave({ successes: 0, failures: 1 }, 1).failures).toBe(3);
    expect(resolveDeathSave({ successes: 1, failures: 0 }, 12)).toMatchObject({
      kind: 'success',
      successes: 2,
    });
  });
});

describe('rollRecharge', () => {
  it('accepts 5-6 and 6 forms', () => {
    // statistical smoke — just ensure it returns shape
    const a = rollRecharge('5-6');
    expect(a.roll).toBeGreaterThanOrEqual(1);
    expect(a.roll).toBeLessThanOrEqual(6);
    const b = rollRecharge('6');
    expect(typeof b.success).toBe('boolean');
  });
});

describe('damageAfterSave + resistances', () => {
  it('halves on save then respects resistance', () => {
    expect(
      damageAfterSave({
        baseDamage: 20,
        saved: true,
        halfOnSuccess: true,
        tier: 'resistant',
      }),
    ).toBe(5);
    expect(
      damageAfterSave({
        baseDamage: 20,
        saved: false,
        halfOnSuccess: true,
        tier: 'immune',
      }),
    ).toBe(0);
  });

  it('detects resistance from stat block text', () => {
    const c = createCombatant({
      name: 'Troll',
      kind: 'npc',
      statBlock: {
        id: 'x',
        system: 'dnd5e',
        origin: 'homebrew',
        slug: 'troll',
        name: 'Troll',
        size: 'Large',
        type: 'giant',
        alignment: 'chaotic evil',
        ac: 15,
        hpAvg: 84,
        hitDice: '8d10+40',
        speed: { walk: 30 },
        abilities: { str: 18, dex: 13, con: 20, int: 7, wis: 9, cha: 7 },
        saves: {},
        skills: {},
        senses: '',
        languages: '',
        cr: '5',
        traits: [],
        actions: [],
        bonusActions: [],
        reactions: [],
        legendaryActions: [],
        source: 'Homebrew',
        resistances: 'bludgeoning from nonmagical attacks',
        immunities: 'poison',
      },
    });
    expect(resistanceTier(c, 'poison')).toBe('immune');
    expect(resistanceTier(c, 'bludgeoning')).toBe('resistant');
    expect(resistanceTier(c, 'fire')).toBe('normal');
    expect(abilityModFromCombatant(c, 'str')).toBe(4);
    expect(
      abilityModFromCombatant({
        ...c,
        statBlock: { ...c.statBlock!, abilityBonuses: { str: 1 } },
      }, 'str'),
    ).toBe(5);
  });

  it('applyResistance halves, doubles, or zeroes', () => {
    expect(applyResistance(21, 'resistant')).toBe(10);
    expect(applyResistance(21, 'vulnerable')).toBe(42);
    expect(applyResistance(21, 'immune')).toBe(0);
    expect(applyResistance(21, 'normal')).toBe(21);
  });
});

function monster(overrides: Partial<StatBlock> = {}): StatBlock {
  return {
    id: 'owl',
    system: 'dnd5e',
    origin: 'homebrew',
    slug: 'owlbear',
    name: 'Owlbear',
    size: 'Large',
    type: 'monstrosity',
    alignment: 'unaligned',
    ac: 13,
    hpAvg: 59,
    hitDice: '7d10+21',
    speed: { walk: 40 },
    abilities: { str: 20, dex: 12, con: 17, int: 3, wis: 12, cha: 7 },
    saves: {},
    skills: {},
    senses: '',
    languages: '',
    cr: '3',
    traits: [],
    actions: [],
    bonusActions: [],
    reactions: [],
    legendaryActions: [],
    source: 'Homebrew',
    ...overrides,
  };
}

describe('saveModFromCombatant', () => {
  it('falls back to the ability modifier when the sheet prints no save', () => {
    const c = createCombatant({ name: 'Owlbear', kind: 'npc', statBlock: monster() });
    expect(saveModFromCombatant(c, 'dex')).toBe(1);
  });

  it('uses the printed save as a total, not a bonus on top of the modifier', () => {
    const c = createCombatant({
      name: 'Owlbear',
      kind: 'npc',
      statBlock: monster({ saves: { dex: 7 } }),
    });
    // 7, not 7 + 1.
    expect(saveModFromCombatant(c, 'dex')).toBe(7);
    // Abilities with no printed save are untouched.
    expect(saveModFromCombatant(c, 'str')).toBe(5);
  });

  it('still stacks the manual overlay — that is what the overlay is for', () => {
    const c = createCombatant({
      name: 'Blessed owlbear',
      kind: 'npc',
      statBlock: monster({ saves: { dex: 7 }, abilityBonuses: { dex: 2 } }),
    });
    expect(saveModFromCombatant(c, 'dex')).toBe(9);
  });

  it('a combatant with no stat block rolls off bare ability modifiers', () => {
    const c = createCombatant({ name: 'Shell', kind: 'npc', dex: 16 });
    expect(saveModFromCombatant(c, 'dex')).toBe(3);
    expect(saveModFromCombatant(c, 'wis')).toBe(0);
  });

  it('rollAbilitySave reports the printed save as the modifier it used', () => {
    const c = createCombatant({
      name: 'Owlbear',
      kind: 'npc',
      statBlock: monster({ saves: { con: 9 } }),
    });
    for (let i = 0; i < 20; i++) {
      const { roll, total, mod } = rollAbilitySave(c, 'con');
      expect(mod).toBe(9);
      expect(total).toBe(roll + 9);
    }
  });
});

describe('initiativeModFromCombatant', () => {
  it('is the Dex modifier when the creature carries no bonus', () => {
    const c = createCombatant({ name: 'Owlbear', kind: 'npc', statBlock: monster() });
    expect(initiativeModFromCombatant(c)).toBe(1);
  });

  it('adds the flat bonus on top of Dex', () => {
    const c = createCombatant({
      name: 'Alert goblin',
      kind: 'npc',
      initiativeBonus: 5,
      statBlock: monster(),
    });
    expect(initiativeModFromCombatant(c)).toBe(6);
  });

  it('takes a penalty too', () => {
    const c = createCombatant({
      name: 'Sluggish',
      kind: 'npc',
      initiativeBonus: -3,
      statBlock: monster(),
    });
    expect(initiativeModFromCombatant(c)).toBe(-2);
  });

  it('reaches the d20 roll both systems make', () => {
    for (const system of ['dnd5e', 'pf2e'] as const) {
      const adapter = getSystemAdapter(system);
      const c = createCombatant({
        name: 'Alert goblin',
        kind: 'npc',
        initiativeBonus: 5,
        statBlock: monster(),
      });
      for (let i = 0; i < 40; i++) {
        const total = adapter.initiative(c);
        // d20 + 1 (Dex) + 5.
        expect(total).toBeGreaterThanOrEqual(7);
        expect(total).toBeLessThanOrEqual(26);
      }
    }
  });

  it('a group roll gives everyone the same die and their own bonus', () => {
    const quick = createCombatant({
      name: 'Quick',
      kind: 'npc',
      initiativeBonus: 4,
      statBlock: monster(),
    });
    const slow = createCombatant({ name: 'Slow', kind: 'npc', statBlock: monster() });
    const filled = fillMissingInitiatives(
      [quick, slow],
      'group',
      getSystemAdapter('dnd5e'),
    );
    expect(filled[0]!.initiative! - filled[1]!.initiative!).toBe(4);
  });
});

describe('withMaxHp', () => {
  it('pulls the current total down when the ceiling drops below it', () => {
    expect(withMaxHp({ hp: 42, maxHp: 42 }, 30)).toEqual({ hp: 30, maxHp: 30 });
  });

  it('leaves a wounded creature wounded when the ceiling rises', () => {
    expect(withMaxHp({ hp: 12, maxHp: 42 }, 50)).toEqual({ hp: 12, maxHp: 50 });
  });

  it('raising the ceiling is not healing', () => {
    expect(withMaxHp({ hp: 42, maxHp: 42 }, 50)).toEqual({ hp: 42, maxHp: 50 });
  });

  it('never leaves a creature with no hit points to have', () => {
    expect(withMaxHp({ hp: 42, maxHp: 42 }, 0)).toEqual({ hp: 1, maxHp: 1 });
    expect(withMaxHp({ hp: 42, maxHp: 42 }, -5)).toEqual({ hp: 1, maxHp: 1 });
  });

  it('settling once beats clamping per keystroke', () => {
    // Retyping 42 as 50, digit by digit. Only the settled value is applied,
    // so the 5 it passes through never reaches the current total.
    const start = { hp: 42, maxHp: 42 };
    expect(withMaxHp(start, 50)).toEqual({ hp: 42, maxHp: 50 });
    // Clamping on the half-typed number is what the bug looked like.
    expect(withMaxHp(start, 5)).toEqual({ hp: 5, maxHp: 5 });
  });
});

describe('foldLegendaryResistance', () => {
  const lich = (
    legendaryResistance: { max: number; used: number },
    limitedUses: { name: string; max: number; used: number }[],
  ) =>
    createCombatant({
      name: 'Lich',
      kind: 'npc',
      legendaryResistance,
      limitedUses,
    });

  it('leaves a creature without the duplicate alone', () => {
    const c = lich({ max: 3, used: 1 }, [
      { name: 'Paralyzing Touch', max: 1, used: 0 },
    ]);
    expect(foldLegendaryResistance(c)).toBe(c);
  });

  it('drops the duplicate pool and keeps the dedicated count', () => {
    const c = foldLegendaryResistance(
      lich({ max: 3, used: 0 }, [
        { name: 'Legendary Resistance', max: 3, used: 0 },
        { name: 'Paralyzing Touch', max: 1, used: 0 },
      ]),
    );
    expect(c.legendaryResistance).toEqual({ max: 3, used: 0 });
    expect(c.limitedUses.map((u) => u.name)).toEqual(['Paralyzing Touch']);
  });

  it('keeps the spend, whichever of the two pips the DM was pressing', () => {
    // The limited-use pip was the only clickable one, so it usually holds the
    // truth — but the Adjust dialog could move the other, so take the higher
    // either way. Giving a burned resistance back changes what happens next;
    // being one short only costs an argument.
    expect(
      foldLegendaryResistance(
        lich({ max: 3, used: 0 }, [
          { name: 'Legendary Resistance', max: 3, used: 2 },
        ]),
      ).legendaryResistance,
    ).toEqual({ max: 3, used: 2 });

    expect(
      foldLegendaryResistance(
        lich({ max: 3, used: 2 }, [
          { name: 'Legendary Resistance', max: 3, used: 0 },
        ]),
      ).legendaryResistance,
    ).toEqual({ max: 3, used: 2 });
  });

  it('adopts the pool count when the dedicated field never got one', () => {
    // A campaign saved before the dedicated field was populated. Folding must
    // not read "max 0" as "this lich has no resistances".
    expect(
      foldLegendaryResistance(
        lich({ max: 0, used: 0 }, [
          { name: 'Legendary Resistance', max: 3, used: 1 },
        ]),
      ).legendaryResistance,
    ).toEqual({ max: 3, used: 1 });
  });

  it('never folds to more spent than the pool holds', () => {
    expect(
      foldLegendaryResistance(
        lich({ max: 2, used: 0 }, [
          { name: 'Legendary Resistance', max: 5, used: 5 },
        ]),
      ).legendaryResistance,
    ).toEqual({ max: 2, used: 2 });
  });
});

describe('foldLegendaryResistance on damaged saves', () => {
  it('fills in missing fields rather than throwing', () => {
    const c = createCombatant({ name: 'Old', kind: 'npc' });
    const broken = { ...c, limitedUses: undefined, legendaryResistance: undefined } as unknown as typeof c;
    const folded = foldLegendaryResistance(broken);
    expect(folded.limitedUses).toEqual([]);
    expect(folded.legendaryResistance).toEqual({ max: 0, used: 0 });
  });

  it('honours an explicit 0 on the block instead of promoting the pool', () => {
    const c = createCombatant({
      name: 'Tamed Lich',
      kind: 'npc',
      legendaryResistance: { max: 0, used: 0 },
      limitedUses: [{ name: 'Legendary Resistance', max: 3, used: 0 }],
    });
    const folded = foldLegendaryResistance({
      ...c,
      statBlock: { legendaryResistancePerDay: 0 } as never,
    });
    expect(folded.legendaryResistance).toEqual({ max: 0, used: 0 });
    expect(folded.limitedUses).toEqual([]);
  });
});

describe('duplicating a combatant', () => {
  it('takes the next free name in the style already in use', () => {
    expect(duplicateName('Goblin A', ['Goblin A', 'Goblin B'])).toBe('Goblin C');
    expect(duplicateName('Ogre', ['Ogre'])).toBe('Ogre 2');
    expect(duplicateName('Ogre 2', ['Ogre', 'Ogre 2'])).toBe('Ogre 3');
  });

  it('comes in fresh, on the same initiative, without the roster link', () => {
    const hurt = {
      ...createCombatant({ name: 'Ogre', kind: 'npc', sourceNpcId: 'n1' }),
      initiative: 12,
      hp: 0,
      maxHp: 59,
      tempHp: 4,
      conditions: [{ name: 'Prone' }],
      limitedUses: [{ name: 'Roar', max: 1, used: 1 }],
      legendaryActions: { max: 3, used: 2 },
    };
    const copy = duplicateCombatant(hurt, [hurt]);
    expect(copy.id).not.toBe(hurt.id);
    expect(copy).toMatchObject({
      name: 'Ogre 2',
      initiative: 12,
      hp: 59,
      tempHp: 0,
      conditions: [],
      sourceNpcId: undefined,
      legendaryActions: { max: 3, used: 0 },
    });
    expect(copy.limitedUses[0]!.used).toBe(0);
    // The original is untouched.
    expect(hurt.limitedUses[0]!.used).toBe(1);
  });
});
