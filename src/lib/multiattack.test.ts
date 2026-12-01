import { describe, expect, it } from 'vitest';
import type { Entry } from '../types';
import {
  formatRoutine,
  isMultiattack,
  multiattackRoutine,
  routineAttacks,
  routineTotal,
} from './multiattack';

const entry = (name: string, desc = ''): Entry => ({ name, desc });

/** Multiattack plus the actions it refers to, as a creature prints them. */
function creature(desc: string, ...actionNames: string[]) {
  return {
    multiattack: entry('Multiattack', desc),
    actions: [entry('Multiattack', desc), ...actionNames.map((n) => entry(n))],
  };
}

describe('isMultiattack', () => {
  it('matches however the sheet cases it', () => {
    expect(isMultiattack({ name: 'Multiattack' })).toBe(true);
    expect(isMultiattack({ name: 'multiattack' })).toBe(true);
    expect(isMultiattack({ name: 'Multiattack (Humanoid Form Only)' })).toBe(true);
  });

  it('does not match an ordinary action', () => {
    expect(isMultiattack({ name: 'Bite' })).toBe(false);
    expect(isMultiattack({ name: 'Claws' })).toBe(false);
  });
});

describe('multiattackRoutine', () => {
  it('reads "one with its X and one with its Y"', () => {
    const { multiattack, actions } = creature(
      'The owlbear makes two attacks: one with its beak and one with its claws.',
      'Beak',
      'Claws',
    );
    expect(multiattackRoutine(multiattack, actions)).toEqual([
      { action: 'Beak', count: 1 },
      { action: 'Claws', count: 1 },
    ]);
  });

  it('never mistakes the leading total for an attack of its own', () => {
    const { multiattack, actions } = creature(
      'The dragon makes three attacks: one with its bite and two with its claws.',
      'Bite',
      'Claws',
    );
    const routine = multiattackRoutine(multiattack, actions);
    expect(routine).toEqual([
      { action: 'Bite', count: 1 },
      { action: 'Claws', count: 2 },
    ]);
    // The "three" is the sum of the parts, not a part.
    expect(routineTotal(routine!)).toBe(3);
  });

  it('reads a count that sits directly before a named attack', () => {
    const { multiattack, actions } = creature(
      "The lich uses Lich's Gaze. It then makes four Arcane Death Burst attacks.",
      "Lich's Gaze",
      'Arcane Death Burst',
    );
    expect(multiattackRoutine(multiattack, actions)).toEqual([
      // No number before it — using something once is still once.
      { action: "Lich's Gaze", count: 1 },
      { action: 'Arcane Death Burst', count: 4 },
    ]);
  });

  it('reads "makes N attacks with its X"', () => {
    const { multiattack, actions } = creature(
      'The owlbear makes two attacks with its claws.',
      'Claws',
    );
    expect(multiattackRoutine(multiattack, actions)).toEqual([
      { action: 'Claws', count: 2 },
    ]);
  });

  it('gives up rather than guess when no action is named', () => {
    const { multiattack, actions } = creature(
      'The knight makes two melee attacks.',
      'Longsword',
      'Heavy Crossbow',
    );
    expect(multiattackRoutine(multiattack, actions)).toBeNull();
  });

  it('matches a singular action against plural prose', () => {
    const { multiattack, actions } = creature(
      'The bear makes two attacks: one with its bite and one with its claws.',
      'Bite',
      'Claw',
    );
    expect(multiattackRoutine(multiattack, actions)).toEqual([
      { action: 'Bite', count: 1 },
      { action: 'Claw', count: 1 },
    ]);
  });

  it('matches a plural action against singular prose', () => {
    const { multiattack, actions } = creature(
      'It makes one claw attack.',
      'Claws',
    );
    expect(multiattackRoutine(multiattack, actions)).toEqual([
      { action: 'Claws', count: 1 },
    ]);
  });

  it('reads digits as readily as words', () => {
    const { multiattack, actions } = creature(
      'The hydra makes 5 bite attacks.',
      'Bite',
    );
    expect(multiattackRoutine(multiattack, actions)).toEqual([
      { action: 'Bite', count: 5 },
    ]);
  });

  it('prefers the longer action name where two overlap', () => {
    const { multiattack, actions } = creature(
      'It makes two Claws of the Deep attacks.',
      'Claws',
      'Claws of the Deep',
    );
    expect(multiattackRoutine(multiattack, actions)).toEqual([
      { action: 'Claws of the Deep', count: 2 },
    ]);
  });

  it('adds up an action named twice', () => {
    const { multiattack, actions } = creature(
      'It makes one bite attack. It then makes two bite attacks.',
      'Bite',
    );
    expect(multiattackRoutine(multiattack, actions)).toEqual([
      { action: 'Bite', count: 3 },
    ]);
  });

  it('keeps the order the sentence makes them in', () => {
    const { multiattack, actions } = creature(
      'It makes one tail attack, then two bite attacks.',
      'Bite',
      'Tail',
    );
    expect(multiattackRoutine(multiattack, actions)?.map((p) => p.action)).toEqual([
      'Tail',
      'Bite',
    ]);
  });

  it('only ever expands Multiattack', () => {
    const bite = entry('Bite', 'The dragon makes two attacks with its claws.');
    expect(multiattackRoutine(bite, [bite, entry('Claws')])).toBeNull();
  });

  it('is null for an empty or missing description', () => {
    expect(multiattackRoutine(entry('Multiattack', ''), [entry('Bite')])).toBeNull();
    expect(
      multiattackRoutine({ name: 'Multiattack', desc: '   ' }, [entry('Bite')]),
    ).toBeNull();
  });

  it('never matches an action name inside a longer word', () => {
    const { multiattack, actions } = creature(
      'The creature makes two bitter remarks.',
      'Bite',
    );
    expect(multiattackRoutine(multiattack, actions)).toBeNull();
  });

  it('reads only the first branch when the wording offers a choice', () => {
    // The real Black Flag lich. Summing every branch gives ten attacks, which
    // is not something the lich can do — "or" and "replace" are alternatives.
    const { multiattack, actions } = creature(
      "The lich uses Lich's Gaze. It then makes four Arcane Death Burst attacks, " +
        'or it makes three Arcane Death Burst attacks and one Death-Infused Rod ' +
        'attack. It can replace one attack with a use of Spellcasting.',
      "Lich's Gaze",
      'Arcane Death Burst',
      'Death-Infused Rod',
      'Spellcasting',
    );
    const routine = multiattackRoutine(multiattack, actions);
    expect(routine).toEqual([
      { action: "Lich's Gaze", count: 1 },
      { action: 'Arcane Death Burst', count: 4 },
    ]);
    expect(routineTotal(routine!)).toBe(5);
  });

  it('drops a "can replace" rider without dropping the routine', () => {
    const { multiattack, actions } = creature(
      'The mage makes two Arcane Burst attacks. It can replace one attack with a ' +
        'use of Spellcasting.',
      'Arcane Burst',
      'Spellcasting',
    );
    expect(multiattackRoutine(multiattack, actions)).toEqual([
      { action: 'Arcane Burst', count: 2 },
    ]);
  });

  it('is untroubled by "Medium or smaller" in the rider that follows', () => {
    const { multiattack, actions } = creature(
      'The owlbear makes one Beak attack and one Claws attack. If both attacks ' +
        'hit a Medium or smaller target, the target is grappled (escape DC 15).',
      'Beak',
      'Claws',
    );
    expect(multiattackRoutine(multiattack, actions)).toEqual([
      { action: 'Beak', count: 1 },
      { action: 'Claws', count: 1 },
    ]);
  });

  it('takes the first branch when "or" sits between two attack names', () => {
    // The real blood hag. Three attacks, with a choice of which — not six.
    const { multiattack, actions } = creature(
      'The blood hag makes three Claw or Blood Bolt attacks and can use ' +
        'Blood-Drinking Hair or Face Peel.',
      'Claws',
      'Blood Bolt',
      'Blood-Drinking Hair',
      'Face Peel',
    );
    expect(multiattackRoutine(multiattack, actions)).toEqual([
      { action: 'Claws', count: 3 },
    ]);
  });

  it('does not add up a list of alternative routines', () => {
    // The real bukavac: four claws, OR two claws and a bite, OR … — never ten.
    const { multiattack, actions } = creature(
      'The bukavac makes four claw attacks, or two claw attacks and one bite ' +
        'attack, or one bite and one gore attack.',
      'Claw',
      'Bite',
      'Gore',
    );
    expect(multiattackRoutine(multiattack, actions)).toEqual([
      { action: 'Claw', count: 4 },
    ]);
  });

  it('refuses to pick a combination the sheet leaves to the DM', () => {
    const { multiattack, actions } = creature(
      'The mordant snare makes four melee attacks, using any combination of ' +
        'tentacle attacks, spike attacks, and filament attacks.',
      'Tentacle',
      'Spike',
      'Filaments',
    );
    expect(multiattackRoutine(multiattack, actions)).toBeNull();
  });

  it('stops at a substitution rather than stacking it on', () => {
    const { multiattack, actions } = creature(
      'The krake spawn makes eight tentacle attacks and one bite attack. It can ' +
        'substitute one constrict attack for two tentacle attacks.',
      'Tentacle',
      'Bite',
      'Constrict',
    );
    expect(multiattackRoutine(multiattack, actions)).toEqual([
      { action: 'Tentacle', count: 8 },
      { action: 'Bite', count: 1 },
    ]);
  });

  it('stops at a grapple rider instead of counting its consequence', () => {
    // The real shambling mound. The Engulf happens because both slams hit; it
    // is not a third attack, and the escape DC in front of it is not a count.
    const { multiattack, actions } = creature(
      'The shambling mound takes two slam attacks. If both attacks hit one ' +
        'Medium or smaller creature, the target is grappled (escape DC 15), ' +
        'and the shambling mound uses Engulf.',
      'Slam',
      'Engulf',
    );
    expect(multiattackRoutine(multiattack, actions)).toEqual([
      { action: 'Slam', count: 2 },
    ]);
  });

  it('never reads a DC as a number of attacks', () => {
    const { multiattack, actions } = creature(
      'It makes two Slam attacks, then (escape DC 15) uses Engulf.',
      'Slam',
      'Engulf',
    );
    expect(multiattackRoutine(multiattack, actions)).toEqual([
      { action: 'Slam', count: 2 },
      // Once, not fifteen.
      { action: 'Engulf', count: 1 },
    ]);
  });

  it('keeps a use that is genuinely part of the routine', () => {
    const { multiattack, actions } = creature(
      'The butatsch can use its Immolating Gaze. It then makes two slam attacks.',
      'Immolating Gaze',
      'Slam',
    );
    expect(multiattackRoutine(multiattack, actions)).toEqual([
      { action: 'Immolating Gaze', count: 1 },
      { action: 'Slam', count: 2 },
    ]);
  });

  it('refuses an absurd count rather than trusting it', () => {
    const { multiattack, actions } = creature(
      'It makes 999 bite attacks.',
      'Bite',
    );
    expect(multiattackRoutine(multiattack, actions)).toEqual([
      { action: 'Bite', count: 20 },
    ]);
  });
});

describe('formatRoutine', () => {
  it('leaves a single attack unadorned and counts the rest', () => {
    expect(
      formatRoutine([
        { action: 'Bite', count: 1 },
        { action: 'Claws', count: 2 },
      ]),
    ).toBe('Bite, Claws ×2');
  });
});

describe('routineAttacks', () => {
  const bite: Entry = { name: 'Bite', desc: '', attackBonus: 7 };
  const claws: Entry = { name: 'Claws', desc: '', attackBonus: 7 };

  it('flattens to one entry per swing, in order', () => {
    const flat = routineAttacks(
      [
        { action: 'Bite', count: 1 },
        { action: 'Claws', count: 2 },
      ],
      [bite, claws],
    );
    expect(flat.map((a) => a.name)).toEqual(['Bite', 'Claws', 'Claws']);
    // Resolved against the real action, so the bonus comes with it.
    expect(flat[0]!.attackBonus).toBe(7);
  });

  it('skips a part whose action has since gone missing', () => {
    const flat = routineAttacks(
      [
        { action: 'Bite', count: 1 },
        { action: 'Vanished', count: 2 },
      ],
      [bite],
    );
    expect(flat.map((a) => a.name)).toEqual(['Bite']);
  });
});
