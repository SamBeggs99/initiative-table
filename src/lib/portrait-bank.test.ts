import { describe, expect, it } from 'vitest';
import {
  autoAssignPortraitId,
  bankPortraitUrl,
  isBankPortraitId,
  PORTRAIT_BANK,
} from './portrait-bank';

describe('portrait-bank', () => {
  it('provides 44 curated portraits with valid bank: IDs and URLs', () => {
    expect(PORTRAIT_BANK.length).toBe(44);
    for (const entry of PORTRAIT_BANK) {
      expect(isBankPortraitId(entry.id)).toBe(true);
      expect(bankPortraitUrl(entry.id)).toBeTruthy();
      expect(entry.shortLabel.length).toBeGreaterThan(0);
    }
    expect(isBankPortraitId('sha256-deadbeef')).toBe(false);
    expect(bankPortraitUrl('sha256-deadbeef')).toBeUndefined();
  });

  it('auto-assigns fitting headshots from monster names, types, and PC classes', () => {
    expect(
      autoAssignPortraitId({
        name: 'Bugbear Marauder',
        type: 'humanoid (goblinoid)',
        kind: 'monster',
      }),
    ).toBe('bank:brute');

    expect(
      autoAssignPortraitId({
        name: 'Goblin Archer 2',
        type: 'humanoid (goblinoid)',
        kind: 'monster',
      }),
    ).toBe('bank:goblin');

    expect(
      autoAssignPortraitId({
        name: 'Ancient Red Dragon',
        type: 'dragon',
        kind: 'monster',
      }),
    ).toBe('bank:dragon');

    expect(
      autoAssignPortraitId({
        name: 'Iron Golem',
        type: 'construct',
        kind: 'monster',
      }),
    ).toBe('bank:construct');

    expect(
      autoAssignPortraitId({
        name: 'Kaelen',
        charClass: 'Fighter',
        kind: 'pc',
      }),
    ).toBe('bank:knight');

    expect(
      autoAssignPortraitId({
        name: 'Sable',
        charClass: 'Rogue',
        kind: 'pc',
      }),
    ).toBe('bank:rogue');
  });

  it('auto-assigns specific undead monster portraits', () => {
    expect(
      autoAssignPortraitId({ name: 'Skeleton Archer', type: 'undead', kind: 'monster' }),
    ).toBe('bank:skeleton-warrior');

    expect(
      autoAssignPortraitId({ name: 'Death Knight', type: 'undead', kind: 'monster' }),
    ).toBe('bank:death-knight');

    expect(
      autoAssignPortraitId({ name: 'Plague Zombie', type: 'undead', kind: 'monster' }),
    ).toBe('bank:zombie');

    expect(
      autoAssignPortraitId({ name: 'Crypt Ghoul', type: 'undead', kind: 'monster' }),
    ).toBe('bank:ghoul');

    expect(
      autoAssignPortraitId({ name: 'Vampire Spawn', type: 'undead', kind: 'monster' }),
    ).toBe('bank:vampire-spawn');

    expect(
      autoAssignPortraitId({ name: 'Count Strahd', type: 'vampire', kind: 'monster' }),
    ).toBe('bank:vampire-lord');

    expect(
      autoAssignPortraitId({ name: 'Vampire Countess Carmilla', type: 'undead', kind: 'monster' }),
    ).toBe('bank:vampire-countess');

    expect(
      autoAssignPortraitId({ name: 'Archlich Acererak', type: 'undead', kind: 'monster' }),
    ).toBe('bank:archlich');

    expect(
      autoAssignPortraitId({ name: 'Shadow Wraith', type: 'undead', kind: 'monster' }),
    ).toBe('bank:wraith');

    expect(
      autoAssignPortraitId({ name: 'Weeping Banshee', type: 'undead', kind: 'monster' }),
    ).toBe('bank:banshee');

    expect(
      autoAssignPortraitId({ name: 'Flameskull', type: 'undead', kind: 'monster' }),
    ).toBe('bank:flameskull');

    expect(
      autoAssignPortraitId({ name: 'Mummy Lord', type: 'undead', kind: 'monster' }),
    ).toBe('bank:mummy-lord');

    expect(
      autoAssignPortraitId({ name: 'Flesh Golem', type: 'construct', kind: 'monster' }),
    ).toBe('bank:flesh-golem');

    expect(
      autoAssignPortraitId({ name: 'Ancient Dracolich', type: 'undead', kind: 'monster' }),
    ).toBe('bank:dracolich');

    expect(
      autoAssignPortraitId({ name: 'Cursed Revenant', type: 'undead', kind: 'monster' }),
    ).toBe('bank:revenant');

    expect(
      autoAssignPortraitId({ name: 'Grave Necromancer', type: 'humanoid', kind: 'monster' }),
    ).toBe('bank:necromancer');
  });

  it('auto-assigns ancestry and gender portraits when hints are present', () => {
    expect(
      autoAssignPortraitId({
        name: 'Lady Lyra',
        type: 'High Elf',
        kind: 'npc',
      }),
    ).toBe('bank:elf-woman');

    expect(
      autoAssignPortraitId({
        name: 'Faelar',
        charClass: 'Wood Elf Ranger',
        kind: 'pc',
      }),
    ).toBe('bank:elf-man');

    expect(
      autoAssignPortraitId({
        name: 'Brunhilde Shieldmaiden',
        type: 'Dwarf',
        kind: 'pc',
      }),
    ).toBe('bank:dwarf-woman');

    expect(
      autoAssignPortraitId({
        name: 'Malakor',
        charClass: 'Tiefling Warlock',
        kind: 'pc',
      }),
    ).toBe('bank:tiefling-man');

    expect(
      autoAssignPortraitId({
        name: 'Zephira',
        charClass: 'Sapphire Dragonborn Sorcerer',
        kind: 'pc',
      }),
    ).toBe('bank:dragonborn-woman');

    expect(
      autoAssignPortraitId({
        name: 'Grommash',
        type: 'Half-Orc',
        kind: 'npc',
      }),
    ).toBe('bank:halforc-man');

    expect(
      autoAssignPortraitId({
        name: 'Pip Bramblefoot',
        type: 'Halfling',
        kind: 'pc',
      }),
    ).toBe('bank:halfling-woman');

    expect(
      autoAssignPortraitId({
        name: 'Tink',
        charClass: 'Gnome Artificer',
        kind: 'pc',
      }),
    ).toBe('bank:gnome-man');

    expect(
      autoAssignPortraitId({
        name: 'Matron Viconia',
        type: 'Drow',
        kind: 'monster',
      }),
    ).toBe('bank:drow-woman');

    expect(
      autoAssignPortraitId({
        name: 'Seraphina',
        charClass: 'Aasimar Paladin',
        kind: 'pc',
      }),
    ).toBe('bank:aasimar-woman');
  });

  it('falls back deterministically for unknown homebrew creatures and ignores numeric suffixes', () => {
    const a = autoAssignPortraitId({ name: 'Brambleback 1', kind: 'monster' });
    const b = autoAssignPortraitId({ name: 'Brambleback 2', kind: 'monster' });
    expect(isBankPortraitId(a)).toBe(true);
    expect(a).toBe(b);
  });
});
