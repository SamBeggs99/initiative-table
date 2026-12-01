import { describe, expect, it } from 'vitest';
import type { StatBlock } from '../types';
import { derivedSaveMod, saveRows, setSave } from './statblock-saves';

function block(overrides: Partial<StatBlock> = {}): StatBlock {
  return {
    id: 'c1',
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
    senses: 'darkvision 60 ft.',
    languages: '—',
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

describe('saveRows', () => {
  it('offers all six abilities on a 5e sheet', () => {
    const rows = saveRows(block(), 'dnd5e');
    expect(rows.map((r) => r.ability)).toEqual([
      'str', 'dex', 'con', 'int', 'wis', 'cha',
    ]);
    expect(rows.map((r) => r.label)).toEqual(['STR', 'DEX', 'CON', 'INT', 'WIS', 'CHA']);
  });

  it('offers only the three Pathfinder prints, by their own names', () => {
    const rows = saveRows(block({ system: 'pf2e' }), 'pf2e');
    expect(rows.map((r) => r.label)).toEqual(['Fort', 'Ref', 'Will']);
    expect(rows.map((r) => r.ability)).toEqual(['con', 'dex', 'wis']);
  });

  it('reports no printed save as null, with the modifier it would fall back to', () => {
    const [str] = saveRows(block(), 'dnd5e');
    expect(str!.value).toBeNull();
    expect(str!.derived).toBe(5);
  });

  it('shows a printed save as the total it is', () => {
    const [, dex] = saveRows(block({ saves: { dex: 7 } }), 'dnd5e');
    expect(dex!.value).toBe(7);
    // Still reports what the bare modifier would have been.
    expect(dex!.derived).toBe(1);
  });

  it('folds the manual overlay into the derived fallback', () => {
    const rows = saveRows(block({ abilityBonuses: { wis: 2 } }), 'dnd5e');
    expect(rows.find((r) => r.ability === 'wis')!.derived).toBe(3);
  });
});

describe('setSave', () => {
  it('records a printed save', () => {
    expect(setSave(block(), 'dex', 7).saves).toEqual({ dex: 7 });
  });

  it('clearing hands the save back to the ability modifier', () => {
    const withSave = block({ saves: { dex: 7, con: 6 } });
    expect(setSave(withSave, 'dex', null).saves).toEqual({ con: 6 });
  });

  it('does not mutate the block it was given', () => {
    const original = block({ saves: { dex: 7 } });
    setSave(original, 'con', 6);
    expect(original.saves).toEqual({ dex: 7 });
  });

  it('writes a Pathfinder save through to the trio the sheet prints', () => {
    const pf = block({
      system: 'pf2e',
      pf2e: {
        level: 4,
        perception: 11,
        fortitude: 10,
        reflex: 8,
        will: 6,
        traits: [],
        actionCosts: {},
      },
    });
    const next = setSave(pf, 'dex', 12);
    expect(next.saves.dex).toBe(12);
    expect(next.pf2e!.reflex).toBe(12);
    // The other two are left exactly as they were.
    expect(next.pf2e!.fortitude).toBe(10);
    expect(next.pf2e!.will).toBe(6);
  });

  it('clearing a Pathfinder save leaves the printed number on the modifier', () => {
    const pf = block({
      system: 'pf2e',
      saves: { wis: 14 },
      pf2e: {
        level: 4,
        perception: 11,
        fortitude: 10,
        reflex: 8,
        will: 14,
        traits: [],
        actionCosts: {},
      },
    });
    const next = setSave(pf, 'wis', null);
    expect(next.saves.wis).toBeUndefined();
    expect(next.pf2e!.will).toBe(derivedSaveMod(pf, 'wis'));
  });
});
