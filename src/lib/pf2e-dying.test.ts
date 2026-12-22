import { describe, expect, it } from 'vitest';
import { createCombatant } from '../types';
import {
  applyDamage,
  applyHealing,
  isPf2eDead,
  pf2eDeathThreshold,
  resolveRecoveryCheck,
  revive,
} from './damage';
import { findConditionDef } from './condition-def';
import { pf2eAdapter } from '../systems/pf2e';
import { PF2E_CONDITIONS } from '../systems/pf2e/conditions';
import type { Combatant } from '../types';

const pc = (patch: Partial<Combatant> = {}): Combatant => ({
  ...createCombatant({ name: 'Ezren', kind: 'pc', hp: 20, maxHp: 20 }),
  ...patch,
});
const opts = { dyingWounded: true };

describe('PF2e dropping to 0 HP', () => {
  it('sets Dying 1 on a fresh drop', () => {
    expect(applyDamage(pc(), 25, opts)).toMatchObject({ hp: 0, dying: 1 });
  });

  it('adds Wounded to Dying on the drop', () => {
    expect(applyDamage(pc({ wounded: 2 }), 25, opts)).toMatchObject({ dying: 3 });
  });

  it('raises Dying by 1 when hit while already dying', () => {
    expect(applyDamage(pc({ hp: 0, dying: 1, wounded: 1 }), 3, opts)).toMatchObject({
      dying: 2,
    });
  });

  it('caps Dying at the death threshold, lowered by Doomed', () => {
    const doomed = pc({ hp: 0, dying: 2, conditions: [{ name: 'Doomed', value: 1 }] });
    expect(pf2eDeathThreshold(doomed)).toBe(3);
    const next = applyDamage(doomed, 5, opts);
    expect(next.dying).toBe(3);
    expect(isPf2eDead({ ...doomed, ...next })).toBe(true);
  });

  it('kills outright on a blow of double max HP', () => {
    expect(applyDamage(pc(), 40, opts)).toMatchObject({ dying: 4 });
  });

  it('knocks out instead of dying on a non-lethal drop', () => {
    const next = applyDamage(pc(), 25, { ...opts, nonLethal: true });
    expect(next).toMatchObject({ hp: 0, unconscious: true });
    expect(next.dying).toBeUndefined();
  });

  it('leaves Dying alone for monsters and for 5e', () => {
    const goblin = createCombatant({ name: 'Goblin', kind: 'npc', hp: 6, maxHp: 6 });
    expect(applyDamage(goblin, 10, opts).dying).toBeUndefined();
    expect(applyDamage(pc(), 25, { deathSaves: true }).dying).toBeUndefined();
  });

  it('gives no Dying when temp HP soaks the whole hit', () => {
    expect(applyDamage(pc({ hp: 0, dying: 1, tempHp: 5 }), 3, opts).dying).toBeUndefined();
  });
});

describe('PF2e healing and reviving', () => {
  it('clears Dying and raises Wounded when healed above 0', () => {
    expect(applyHealing(pc({ hp: 0, dying: 2, wounded: 1 }), 5)).toMatchObject({
      hp: 5,
      dying: 0,
      wounded: 2,
    });
  });

  it('starts Wounded at 1', () => {
    expect(applyHealing(pc({ hp: 0, dying: 1 }), 5)).toMatchObject({ dying: 0, wounded: 1 });
  });

  it('does not touch Wounded for a stable hero (Dying 0) or a hero still up', () => {
    expect(applyHealing(pc({ hp: 0, dying: 0, wounded: 1 }), 5).wounded).toBeUndefined();
    expect(applyHealing(pc({ hp: 10, wounded: 1 }), 5).wounded).toBeUndefined();
  });

  it('raises Wounded on a one-click revive from Dying', () => {
    expect(revive(pc({ hp: 0, dying: 2, wounded: 0 }))).toMatchObject({
      hp: 1,
      dying: 0,
      wounded: 1,
    });
  });
});

describe('PF2e recovery check', () => {
  const dying = (d: number, extra: Partial<Combatant> = {}) => pc({ hp: 0, dying: d, ...extra });

  it('uses DC 10 + Dying', () => {
    expect(resolveRecoveryCheck(dying(2), 12).dc).toBe(12);
  });

  it('success lowers Dying by 1, failure raises it by 1', () => {
    expect(resolveRecoveryCheck(dying(2), 12)).toMatchObject({ degree: 'success', dying: 1 });
    expect(resolveRecoveryCheck(dying(2), 11)).toMatchObject({ degree: 'failure', dying: 3 });
  });

  it('critical success lowers by 2 and critical failure raises by 2', () => {
    // DC 13: a natural 20 is a critical success, 3 → 1.
    expect(resolveRecoveryCheck(dying(3), 20)).toMatchObject({
      degree: 'critical-success',
      dying: 1,
    });
    // DC 11: 1 is a critical failure, 1 → 3.
    expect(resolveRecoveryCheck(dying(1), 1)).toMatchObject({
      degree: 'critical-failure',
      dying: 3,
    });
  });

  it('a natural 20 or 1 shifts the degree one step', () => {
    // DC 13: 20 is a success by total, bumped to critical success.
    expect(resolveRecoveryCheck(dying(3), 20).degree).toBe('critical-success');
    // DC 11: 1 is ≤ DC−10 so already a critical failure; stays there.
    expect(resolveRecoveryCheck(dying(1), 1).degree).toBe('critical-failure');
    // DC 12: 2 is a critical failure by total; 1 can only stay there.
    expect(resolveRecoveryCheck(dying(2), 2).degree).toBe('critical-failure');
  });

  it('reaching 0 loses Dying and gains Wounded (stable)', () => {
    expect(resolveRecoveryCheck(dying(1, { wounded: 1 }), 15)).toMatchObject({
      outcome: 'stable',
      dying: 0,
      wounded: 2,
    });
  });

  it('reaching the threshold is death', () => {
    expect(resolveRecoveryCheck(dying(3), 5)).toMatchObject({ outcome: 'dead', dying: 4 });
  });
});

describe('PF2e valued conditions', () => {
  it('only Frightened ticks down on its own', () => {
    const ticking = PF2E_CONDITIONS.filter((c) => c.ticksDown != null).map((c) => c.id);
    expect(ticking).toEqual(['frightened']);
  });

  it('Frightened 2 lasts two turn ends; Clumsy, Enfeebled, Stupefied stay', () => {
    let c = pc({
      conditions: [
        { name: 'Frightened', value: 2 },
        { name: 'Clumsy', value: 1 },
        { name: 'Enfeebled', value: 2 },
        { name: 'Stupefied', value: 1 },
      ],
    });
    c = pf2eAdapter.onTurnEnd(c).combatant;
    expect(c.conditions).toContainEqual({ name: 'Frightened', value: 1 });
    const second = pf2eAdapter.onTurnEnd(c);
    expect(second.expired).toEqual(['Frightened']);
    expect(second.combatant.conditions.map((q) => `${q.name} ${q.value}`)).toEqual([
      'Clumsy 1',
      'Enfeebled 2',
      'Stupefied 1',
    ]);
  });

  it('finds valued conditions by name or id, any case', () => {
    expect(findConditionDef(PF2E_CONDITIONS, ' frightened ')).toMatchObject({ valued: true });
    expect(findConditionDef(PF2E_CONDITIONS, 'flat-footed')?.name).toBe('Off-Guard');
    expect(findConditionDef(PF2E_CONDITIONS, 'Prone')?.valued).toBe(false);
    expect(findConditionDef(PF2E_CONDITIONS, 'Bless')).toBeUndefined();
  });
});
