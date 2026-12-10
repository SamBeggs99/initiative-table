import { describe, expect, it } from 'vitest';
import { pf2eModToScore } from './bestiary/normalize-nethys';
import {
  abilityModifier,
  abilityScoreFromModifier,
  formatAbility,
  adjustAbilityBonus,
  blankStatBlock,
  draftFromImport,
  estimateChallenge,
  exportCreatureJson,
  formatAbilityScore,
  HOMEBREW_EXPORT_WARNING,
  hasLegendaryActions,
  hpAvgFromHitDice,
  legendaryCountOf,
  legendaryResistanceCountOf,
  limitedUseOf,
  parsedLegendaryResistance,
  proficiencyBonusFromCr,
} from './statblock-derived';
import { parseStatBlockText } from './statblock-import';
import { getSystemAdapter } from '../systems';

describe('statblock derived values', () => {
  it('formats ability scores the same for 5e and PF2e', () => {
    expect(abilityModifier(9)).toBe(-1);
    expect(abilityModifier(10)).toBe(0);
    expect(abilityModifier(16)).toBe(3);
    expect(formatAbilityScore(9)).toBe('9 (-1)');
    expect(formatAbilityScore(16)).toBe('16 (+3)');
    expect(formatAbilityScore(16, 1)).toBe('16 (+4)');
    expect(formatAbilityScore(16, -1)).toBe('16 (+2)');
  });

  it('derives proficiency from CR and hpAvg from hit dice', () => {
    expect(proficiencyBonusFromCr('1/4')).toBe(2);
    expect(proficiencyBonusFromCr('11')).toBe(4);
    expect(proficiencyBonusFromCr('30')).toBe(9);
    expect(hpAvgFromHitDice('18d10+36')).toBe(135);
  });

  it('keeps printed scores and stacks a manual modifier overlay', () => {
    expect(adjustAbilityBonus(undefined, 'str', 1)).toEqual({ str: 1 });
    expect(adjustAbilityBonus({ str: 1 }, 'str', 1)).toEqual({ str: 2 });
    expect(adjustAbilityBonus({ str: 1 }, 'str', -1)).toBeUndefined();
    expect(adjustAbilityBonus({ str: 5 }, 'str', 1)).toEqual({ str: 5 });
    expect(adjustAbilityBonus({ str: 1, dex: 2 }, 'str', -1)).toEqual({ dex: 2 });
  });

  it('labels challenge estimate as an estimate', () => {
    const est = estimateChallenge({ hpAvg: 136, ac: 18, cr: '8' });
    expect(est.label).toMatch(/estimate/i);
    expect(est.note).toMatch(/not a calculation/i);
  });
});

describe('homebrew drafts', () => {
  it('blanks default to campaign system and campaign scope', () => {
    const five = blankStatBlock('dnd5e', { campaignId: 'c1' });
    expect(five.system).toBe('dnd5e');
    expect(five.origin).toBe('homebrew');
    expect(five.campaignId).toBe('c1');
    expect(five.pf2e).toBeUndefined();

    const pf = blankStatBlock('pf2e', { campaignId: 'c1' });
    expect(pf.pf2e?.level).toBe(0);
    expect(getSystemAdapter('pf2e').statBlockForm.showPf2eBlock).toBe(true);
    expect(getSystemAdapter('dnd5e').statBlockForm.showLegendaryBlock).toBe(true);
  });

  it('import path lands in a homebrew draft with derivedFrom cleared', () => {
    const raw = `
Goblin
Small humanoid (goblinoid), neutral evil
Armor Class 15 (leather armor, shield)
Hit Points 7 (2d6)
Speed 30 ft.
STR DEX CON INT WIS CHA
8 (−1) 14 (+2) 10 (+0) 10 (+0) 8 (−1) 8 (−1)
Senses darkvision 60 ft., passive Perception 9
Languages Common, Goblin
Challenge 1/4 (50 XP)
Nimble Escape. The goblin can take the Disengage or Hide action as a bonus action.
Actions
Scimitar. Melee Weapon Attack: +4 to hit. Hit: 5 (1d6 + 2) slashing damage.
`.trim();
    const parsed = parseStatBlockText(raw);
    const draft = draftFromImport(parsed.statBlock, {
      system: 'dnd5e',
      campaignId: 'camp',
    });
    expect(draft.origin).toBe('homebrew');
    expect(draft.campaignId).toBe('camp');
    expect(draft.name).toBe('Goblin');
    expect(draft.derivedFromId).toBeUndefined();
    expect(HOMEBREW_EXPORT_WARNING).toMatch(/unacceptable/i);
    expect(exportCreatureJson(draft)).toContain('"name": "Goblin"');
  });
});

describe('abilities per system', () => {
  it('writes 5e as a score with the modifier, PF2e as the modifier alone', () => {
    expect(formatAbility(18, 'score')).toBe('18 (+4)');
    expect(formatAbility(18, 'modifier')).toBe('+4');
    expect(formatAbility(9, 'score')).toBe('9 (-1)');
    expect(formatAbility(9, 'modifier')).toBe('-1');
    expect(formatAbility(10, 'modifier')).toBe('+0');
  });

  it('carries a hand-applied bonus into either style', () => {
    expect(formatAbility(18, 'modifier', 1)).toBe('+5');
    expect(formatAbility(18, 'score', 1)).toBe('18 (+5)');
  });

  it('round-trips a PF2e modifier through the stored score', () => {
    for (let mod = -5; mod <= 10; mod++) {
      const score = abilityScoreFromModifier(mod);
      expect(abilityModifier(score)).toBe(mod);
      // The editor and the Nethys importer must agree on the same score,
      // or a synced creature would change the moment it is opened.
      expect(score).toBe(pf2eModToScore(mod));
    }
  });
});

describe('legendary actions per round', () => {
  const legendary = (over: Partial<Parameters<typeof legendaryCountOf>[0]> = {}) => ({
    legendaryActions: [{ name: 'Tail Attack', desc: 'The dragon makes a tail attack.' }],
    legendaryDesc: undefined,
    legendaryActionsPerRound: undefined,
    ...over,
  });

  it('counts nothing for a creature with no legendary block', () => {
    const plain = { legendaryActions: [], legendaryDesc: undefined };
    expect(hasLegendaryActions(plain)).toBe(false);
    expect(legendaryCountOf(plain)).toBe(0);
  });

  it('reads the count out of the book wording', () => {
    expect(
      legendaryCountOf(
        legendary({
          legendaryDesc:
            'The dragon can take 3 legendary actions, choosing from the options below.',
        }),
      ),
    ).toBe(3);
    expect(
      legendaryCountOf(
        legendary({
          legendaryDesc: 'The lich can take 1 legendary action at the end of another turn.',
        }),
      ),
    ).toBe(1);
  });

  it('falls back to three when the prose is not the book wording', () => {
    // This is the trap the explicit field exists for: a hand-written
    // description reads as three whatever it actually says.
    expect(
      legendaryCountOf(legendary({ legendaryDesc: 'Acts twice between turns.' })),
    ).toBe(3);
    expect(legendaryCountOf(legendary())).toBe(3);
  });

  it('an explicit count beats the prose', () => {
    expect(
      legendaryCountOf(
        legendary({
          legendaryDesc: 'The dragon can take 3 legendary actions.',
          legendaryActionsPerRound: 1,
        }),
      ),
    ).toBe(1);
  });

  it('treats an explicit zero as a real answer, not a missing one', () => {
    expect(
      legendaryCountOf(
        legendary({
          legendaryDesc: 'The dragon can take 3 legendary actions.',
          legendaryActionsPerRound: 0,
        }),
      ),
    ).toBe(0);
  });

  it('an explicit count stands even with no legendary entries yet', () => {
    expect(
      legendaryCountOf({
        legendaryActions: [],
        legendaryDesc: undefined,
        legendaryActionsPerRound: 2,
      }),
    ).toBe(2);
  });

  it('never returns a negative or fractional pool', () => {
    expect(legendaryCountOf(legendary({ legendaryActionsPerRound: -2 }))).toBe(0);
    expect(legendaryCountOf(legendary({ legendaryActionsPerRound: 2.7 }))).toBe(2);
  });
});

describe('legendary resistance per day', () => {
  const withTraits = (traits: { name: string; desc: string }[], over = {}) => ({
    traits,
    legendaryResistancePerDay: undefined,
    ...over,
  });

  it('reads the bracket the book puts in the trait name', () => {
    const block = withTraits([
      { name: 'Legendary Resistance (3/Day)', desc: 'If it fails a save, it can succeed instead.' },
    ]);
    expect(parsedLegendaryResistance(block)).toBe(3);
    expect(legendaryResistanceCountOf(block)).toBe(3);
  });

  it('comes out zero when the trait says it in words — the silent case', () => {
    // Nothing is wrong on screen: the creature just quietly has no resistance.
    const block = withTraits([
      { name: 'Legendary Resistance', desc: 'Three times a day it can turn a failed save into a success.' },
    ]);
    expect(parsedLegendaryResistance(block)).toBe(0);
    expect(legendaryResistanceCountOf(block)).toBe(0);
  });

  it('an explicit count rescues exactly that case', () => {
    const block = withTraits(
      [{ name: 'Legendary Resistance', desc: 'Three times a day…' }],
      { legendaryResistancePerDay: 3 },
    );
    expect(legendaryResistanceCountOf(block)).toBe(3);
  });

  it('an explicit count beats a bracket that disagrees', () => {
    const block = withTraits(
      [{ name: 'Legendary Resistance (3/Day)', desc: '' }],
      { legendaryResistancePerDay: 1 },
    );
    expect(legendaryResistanceCountOf(block)).toBe(1);
  });

  it('an explicit zero means a creature that really has none', () => {
    const block = withTraits(
      [{ name: 'Legendary Resistance (3/Day)', desc: '' }],
      { legendaryResistancePerDay: 0 },
    );
    expect(legendaryResistanceCountOf(block)).toBe(0);
  });

  it('is zero for a creature with no such trait', () => {
    expect(legendaryResistanceCountOf(withTraits([{ name: 'Keen Smell', desc: '' }]))).toBe(0);
  });
});

describe('limitedUseOf', () => {
  it('reads a recharge range off the name', () => {
    expect(limitedUseOf({ name: 'Fire Breath (Recharge 5-6)', desc: '' })).toEqual({
      name: 'Fire Breath (Recharge 5-6)',
      max: 1,
      recharge: '5-6',
    });
  });

  it('reads a per-day pool off the name', () => {
    expect(limitedUseOf({ name: 'Frightful Presence (1/Day)', desc: '' })).toEqual({
      name: 'Frightful Presence (1/Day)',
      max: 1,
    });
  });

  it('finds nothing when the recharge is only described in prose', () => {
    // The gap the explicit field exists for — no pool, no pip, no warning.
    expect(
      limitedUseOf({
        name: 'Fire Breath',
        desc: "It can't use this again until it recharges on a 5 or 6.",
      }),
    ).toBeNull();
  });

  it('an explicit entry rescues that action', () => {
    expect(
      limitedUseOf({
        name: 'Fire Breath',
        desc: 'Recharges on a 5 or 6.',
        limitedUse: { max: 1, recharge: '5-6' },
      }),
    ).toEqual({ name: 'Fire Breath', max: 1, recharge: '5-6' });
  });

  it('an explicit entry beats the name', () => {
    expect(
      limitedUseOf({
        name: 'Fire Breath (Recharge 5-6)',
        desc: '',
        limitedUse: { max: 3 },
      }),
    ).toEqual({ name: 'Fire Breath (Recharge 5-6)', max: 3 });
  });

  it('an explicit zero means unlimited, even when the name looks limited', () => {
    expect(
      limitedUseOf({
        name: 'Fire Breath (Recharge 5-6)',
        desc: '',
        limitedUse: { max: 0 },
      }),
    ).toBeNull();
  });

  it('ignores a blank recharge string rather than tracking an empty one', () => {
    expect(
      limitedUseOf({ name: 'Smite', desc: '', limitedUse: { max: 2, recharge: '  ' } }),
    ).toEqual({ name: 'Smite', max: 2 });
  });

  it('keeps the canonical name for Legendary Resistance', () => {
    expect(
      limitedUseOf({ name: 'Legendary Resistance (3/Day)', desc: '' })?.name,
    ).toBe('Legendary Resistance');
  });
});

describe('limitedUseOf fractional max (regression)', () => {
  it('floors before the unlimited check so 0.5 is no pool', () => {
    expect(
      limitedUseOf({ name: 'Zap', desc: '', limitedUse: { max: 0.5 } }),
    ).toBeNull();
    expect(
      limitedUseOf({ name: 'Zap', desc: '', limitedUse: { max: 2.7 } })?.max,
    ).toBe(2);
  });
});
