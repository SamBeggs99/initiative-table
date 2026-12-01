import { describe, expect, it } from 'vitest';
import { addDice } from './dice';
import type { Spell } from '../types';
import { castLevels, parseUpcastRule, upcastAt } from './spell-upcast';

function spell(over: Partial<Spell> = {}): Spell {
  return {
    id: 's1',
    system: 'dnd5e',
    origin: 'bundled',
    slug: 'fireball',
    name: 'Fireball',
    level: 3,
    school: 'evocation',
    castingTime: '1 action',
    range: '150 feet',
    components: 'V, S, M',
    duration: 'Instantaneous',
    classes: ['Sorcerer', 'Wizard'],
    desc: 'Each creature in a 20-foot-radius sphere must make a Dexterity saving throw. A target takes 8d6 fire damage on a failed save, or half as much damage on a successful one.',
    higherLevel:
      'When you cast this spell using a spell slot of 4th level or higher, the damage increases by 1d6 for each slot level above 3rd.',
    source: 'SRD',
    createdAt: 1,
    updatedAt: 1,
    ...over,
  };
}

describe('addDice', () => {
  it('folds dice of the same size together', () => {
    expect(addDice('8d6', '1d6', 2)).toBe('10d6');
  });

  it('keeps dice of different sizes apart rather than collapsing them', () => {
    expect(addDice('4d8', '1d6', 2)).toBe('4d8+2d6');
  });

  it('carries a flat modifier through', () => {
    expect(addDice('1d8+3', '1d8', 1)).toBe('2d8+3');
  });

  it('times of zero just normalises the base', () => {
    expect(addDice('8d6', '1d6', 0)).toBe('8d6');
  });

  it('scales the increment’s own modifier too', () => {
    expect(addDice('1d4', '1d4+1', 3)).toBe('4d4+3');
  });
});

describe('parseUpcastRule', () => {
  it('reads the standard 5e wording', () => {
    expect(parseUpcastRule(spell())).toEqual({
      dice: '1d6',
      baseLevel: 3,
      perLevels: 1,
    });
  });

  it('reads a healing spell the same way', () => {
    const cure = spell({
      name: 'Cure Wounds',
      level: 1,
      higherLevel:
        'When you cast this spell using a spell slot of 2nd level or higher, the healing increases by 1d8 for each slot level above 1st.',
    });
    expect(parseUpcastRule(cure)).toEqual({
      dice: '1d8',
      baseLevel: 1,
      perLevels: 1,
    });
  });

  it('reads a rule that lands every second level', () => {
    const weapon = spell({
      name: 'Spiritual Weapon',
      level: 2,
      higherLevel:
        'When you cast this spell using a spell slot of 3rd level or higher, the damage increases by 1d8 for every two slot levels above 2nd.',
    });
    expect(parseUpcastRule(weapon)).toEqual({
      dice: '1d8',
      baseLevel: 2,
      perLevels: 2,
    });
  });

  it('reads wording that puts words between the dice and the cadence', () => {
    const smite = spell({
      name: 'Searing Smite',
      level: 1,
      higherLevel:
        'When you cast this spell using a spell slot of 2nd level or higher, the initial extra damage dealt by the attack increases by 1d6 for each slot level above 1st.',
    });
    expect(parseUpcastRule(smite)).toEqual({
      dice: '1d6',
      baseLevel: 1,
      perLevels: 1,
    });
  });

  it('refuses scaling that is not dice', () => {
    // Magic Missile gains darts, Aid gains flat hit points. Both scale; neither
    // scales by something we can add to a damage expression.
    const missile = spell({
      name: 'Magic Missile',
      level: 1,
      higherLevel:
        'When you cast this spell using a spell slot of 2nd level or higher, the spell creates one more dart for each slot level above 1st.',
    });
    expect(parseUpcastRule(missile)).toBeNull();

    const aid = spell({
      name: 'Aid',
      level: 2,
      higherLevel:
        "When you cast this spell using a spell slot of 3rd level or higher, a target's hit points increase by an additional 5 for each slot level above 2nd.",
    });
    expect(parseUpcastRule(aid)).toBeNull();
  });

  it('returns null when the spell says nothing about higher levels', () => {
    expect(parseUpcastRule(spell({ higherLevel: undefined }))).toBeNull();
  });

  it('leaves cantrips alone — their table is character level, not slots', () => {
    const firebolt = spell({
      name: 'Fire Bolt',
      level: 0,
      higherLevel:
        "This spell's damage increases by 1d10 when you reach 5th level (2d10), 11th level (3d10), and 17th level (4d10).",
    });
    expect(parseUpcastRule(firebolt)).toBeNull();
  });

  it('does not stitch a rule out of two unrelated sentences', () => {
    const odd = spell({
      higherLevel:
        'The fire spreads around corners and deals 2d6 damage to objects. You may cast it for each slot level above 3rd.',
    });
    expect(parseUpcastRule(odd)).toBeNull();
  });

  it('reads the PF2e heighten shorthand', () => {
    const pf = spell({
      system: 'pf2e',
      level: 3,
      higherLevel: undefined,
      pf2e: {
        traditions: ['arcane'],
        traits: ['fire'],
        actions: 2,
        heighten: 'Heightened (+1) The damage increases by 2d6.',
      },
    });
    expect(parseUpcastRule(pf)).toEqual({
      dice: '2d6',
      baseLevel: 3,
      perLevels: 1,
    });
  });
});

describe('upcastAt', () => {
  it('leaves a spell cast at its own level alone', () => {
    const at = upcastAt(spell(), 3)!;
    expect(at.steps).toBe(0);
    expect(at.added).toBeNull();
    expect(at.total).toBe('8d6');
    expect(at.type).toBe('fire');
  });

  it('adds a die per slot level above the base', () => {
    expect(upcastAt(spell(), 5)!).toMatchObject({
      steps: 2,
      added: '2d6',
      total: '10d6',
      type: 'fire',
    });
    expect(upcastAt(spell(), 9)!.total).toBe('14d6');
  });

  it('never subtracts dice for a level below the spell itself', () => {
    const at = upcastAt(spell(), 1)!;
    expect(at.steps).toBe(0);
    expect(at.total).toBe('8d6');
  });

  it('only steps on every second level when the rule says so', () => {
    const weapon = spell({
      name: 'Spiritual Weapon',
      level: 2,
      desc: 'The weapon deals 1d8 force damage on a hit.',
      higherLevel:
        'When you cast this spell using a spell slot of 3rd level or higher, the damage increases by 1d8 for every two slot levels above 2nd.',
    });
    expect(upcastAt(weapon, 3)!.steps).toBe(0);
    expect(upcastAt(weapon, 4)!).toMatchObject({ steps: 1, total: '2d8' });
    expect(upcastAt(weapon, 6)!).toMatchObject({ steps: 2, total: '3d8' });
  });

  it('gives the increment alone when the spell prints no damage to add it to', () => {
    // Cure Wounds heals; nothing in its text is "N damage", so there is no
    // base expression — but how much the upcast adds is still worth knowing.
    const cure = spell({
      name: 'Cure Wounds',
      level: 1,
      desc: 'A creature you touch regains a number of hit points equal to 1d8 + your spellcasting ability modifier.',
      higherLevel:
        'When you cast this spell using a spell slot of 2nd level or higher, the healing increases by 1d8 for each slot level above 1st.',
    });
    const at = upcastAt(cure, 3)!;
    expect(at.steps).toBe(2);
    expect(at.added).toBe('2d8');
    expect(at.total).toBeNull();
  });

  it('is null for a spell with no computable rule', () => {
    expect(upcastAt(spell({ higherLevel: undefined }), 5)).toBeNull();
  });
});

describe('castLevels', () => {
  it('runs from the spell’s own level to the 5e ceiling', () => {
    expect(castLevels(spell())).toEqual([3, 4, 5, 6, 7, 8, 9]);
  });

  it('runs to rank 10 for Pathfinder', () => {
    expect(castLevels(spell({ system: 'pf2e', level: 8 }))).toEqual([8, 9, 10]);
  });

  it('starts a cantrip at 1 rather than 0', () => {
    expect(castLevels(spell({ level: 0 }))[0]).toBe(1);
  });
});
