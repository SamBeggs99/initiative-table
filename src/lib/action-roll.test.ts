import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  formatActionReference,
  formatSwingLogLine,
  rollCombatAction,
} from './action-roll';
import type { Entry } from '../types';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('rollCombatAction', () => {
  it('rolls d20 attack and damage for a standard weapon action', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5); // d20 = 11, d6 = 4
    const scimitar: Entry = {
      name: 'Scimitar',
      desc: 'Melee Weapon Attack: +4 to hit, reach 5 ft. Hit: 5 (1d6 + 2) slashing damage.',
      attackBonus: 4,
      damage: { expr: '1d6+2', type: 'slashing' },
    };
    const res = rollCombatAction({
      id: 'roll-1',
      actorId: 'a1',
      actorName: 'Goblin Boss',
      entry: scimitar,
      actions: [scimitar],
      mode: 'flat',
    });

    expect(res.swings).toHaveLength(1);
    const swing = res.swings[0]!;
    expect(swing.attack?.natural).toBe(11);
    expect(swing.attack?.total).toBe(15);
    expect(swing.attack?.isCrit).toBe(false);
    expect(swing.totalDamage).toBe(6);
    expect(res.totalDamage).toBe(6);
    expect(res.damageByType).toEqual([{ amount: 6, type: 'slashing' }]);
    expect(formatSwingLogLine(swing)).toContain('to hit 15');
  });

  it('doubles damage dice on a natural 20 crit and detects nat 1 fumbles', () => {
    const spear: Entry = {
      name: 'Morningstar',
      desc: 'Melee Weapon Attack: +4 to hit. Hit: 11 (2d8 + 2) piercing damage.',
      attackBonus: 4,
      damage: { expr: '2d8+2', type: 'piercing' },
    };

    vi.spyOn(Math, 'random').mockReturnValue(0.99); // d20 = 20, each d8 = 8 → 4d8 + 2 = 34
    const critRes = rollCombatAction({
      id: 'roll-crit',
      actorId: 'a2',
      actorName: 'Bugbear',
      entry: spear,
      actions: [spear],
      mode: 'flat',
    });
    expect(critRes.swings[0]!.attack?.isCrit).toBe(true);
    expect(critRes.hasAnyCrit).toBe(true);
    expect(critRes.totalDamage).toBe(34);

    vi.spyOn(Math, 'random').mockReturnValue(0.0); // d20 = 1
    const fumbleRes = rollCombatAction({
      id: 'roll-fumble',
      actorId: 'a2',
      actorName: 'Bugbear',
      entry: spear,
      actions: [spear],
      mode: 'flat',
    });
    expect(fumbleRes.swings[0]!.attack?.isFumble).toBe(true);
    expect(fumbleRes.swings[0]!.attack?.total).toBe(5);
  });

  it('supports advantage and disadvantage attack rolls', () => {
    const bow: Entry = {
      name: 'Shortbow',
      desc: 'Ranged Weapon Attack: +5 to hit. Hit: 6 (1d6 + 3) piercing damage.',
      attackBonus: 5,
      damage: { expr: '1d6+3', type: 'piercing' },
    };

    const seq = [0.1, 0.85, 0.5]; // d20 rolls: 3 and 18, d6 = 4
    let idx = 0;
    vi.spyOn(Math, 'random').mockImplementation(() => seq[idx++] ?? 0.5);
    const adv = rollCombatAction({
      id: 'roll-adv',
      actorId: 'a3',
      actorName: 'Archer',
      entry: bow,
      actions: [bow],
      mode: 'adv',
    });
    expect(adv.swings[0]!.attack?.natural).toBe(18);
    expect(adv.swings[0]!.attack?.total).toBe(23);

    idx = 0;
    const dis = rollCombatAction({
      id: 'roll-dis',
      actorId: 'a3',
      actorName: 'Archer',
      entry: bow,
      actions: [bow],
      mode: 'dis',
    });
    expect(dis.swings[0]!.attack?.natural).toBe(3);
    expect(dis.swings[0]!.attack?.total).toBe(8);
  });

  it('expands Multiattack into multiple linked swings', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
    const scimitar: Entry = {
      name: 'Scimitar',
      desc: 'Melee Weapon Attack: +4 to hit. Hit: 5 (1d6 + 2) slashing damage.',
      attackBonus: 4,
      damage: { expr: '1d6+2', type: 'slashing' },
    };
    const multi: Entry = {
      name: 'Multiattack',
      desc: 'The goblin makes two attacks with its Scimitar.',
    };

    const res = rollCombatAction({
      id: 'roll-multi',
      actorId: 'a4',
      actorName: 'Goblin Boss',
      entry: multi,
      actions: [multi, scimitar],
      mode: 'flat',
    });
    expect(res.swings).toHaveLength(2);
    expect(res.totalDamage).toBe(12);
    expect(res.routineLabel).toBeTruthy();
  });

  it('formats a clean reference summary for actions', () => {
    const slam: Entry = {
      name: 'Slam',
      desc: 'Melee Weapon Attack: +6 to hit. Hit: 10 (2d6 + 3) bludgeoning damage.',
      attackBonus: 6,
      damage: { expr: '2d6+3', type: 'bludgeoning' },
    };
    expect(formatActionReference(slam)).toBe('Slam +6 — 2d6+3 bludgeoning');
  });
});
