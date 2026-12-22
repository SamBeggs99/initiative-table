import { averageOf, rollExpression } from '../dice';
import { resolveHpEntry, type HpEntry } from '../hp-entry';
import { LEGENDARY_RESISTANCE, parseSpellSlots } from '../parse';
import {
  legendaryCountOf,
  legendaryResistanceCountOf,
  limitedUseOf,
} from '../statblock-derived';
import type { Combatant, HpRollMode, LimitedUse, StatBlock } from '../../types';
import { createCombatant } from '../../types';
import { autoAssignPortraitId } from '../portrait-bank';
import { newId } from '../uuid';

const SUFFIXES = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

function rollHp(block: StatBlock, mode: HpRollMode): number {
  if (mode === 'average' || !block.hitDice) return block.hpAvg;
  try {
    return Math.max(1, rollExpression(block.hitDice).total);
  } catch {
    return block.hpAvg;
  }
}

/**
 * Every limited-use pool the block states, minus the one that already has a
 * counter of its own.
 *
 * "Legendary Resistance (3/Day)" is a trait with a bracket in its name, so the
 * generic parser claims it exactly as it claims a dragon's breath — and
 * `legendaryResistanceCountOf` reads the same trait into the dedicated field.
 * Every legendary creature was therefore built carrying the count twice, as
 * two pips over one resource, neither moving when the other was spent. A DM
 * who burned a resistance on the pip to the right had the pip to the left
 * still insisting all three were in hand.
 *
 * The dedicated counter wins where it has a number, because it is what the
 * sheet, the editor and the LR pip all read. Where it has none — a limit the
 * DM typed on the entry by hand, which `legendaryResistanceCountOf` does not
 * look at — the generic pool is the only tracker there is, and dropping it
 * would lose the resource rather than de-duplicate it.
 */
function hydrateLimitedUses(block: StatBlock): LimitedUse[] {
  // An explicit per-day value (0 included) means the dedicated field owns the
  // count, so the trait must not resurface as a generic pool.
  const ownedByResistance =
    block.legendaryResistancePerDay != null ||
    legendaryResistanceCountOf(block) > 0;
  const uses: LimitedUse[] = [];
  const seen = new Set<string>();
  for (const entry of [
    ...block.traits,
    ...block.actions,
    ...block.bonusActions,
    ...block.reactions,
  ]) {
    const resolved = limitedUseOf(entry);
    if (!resolved) continue;
    if (ownedByResistance && resolved.name === LEGENDARY_RESISTANCE) continue;
    if (seen.has(resolved.name)) continue;
    seen.add(resolved.name);
    uses.push({
      name: resolved.name,
      max: resolved.max,
      used: 0,
      recharge: resolved.recharge,
    });
  }
  return uses;
}

function hydrateLegendaryResistance(block: StatBlock): { max: number; used: number } {
  return { max: legendaryResistanceCountOf(block), used: 0 };
}

function hydrateLegendaryActions(block: StatBlock): { max: number; used: number } {
  return { max: legendaryCountOf(block), used: 0 };
}

function hydrateSpellSlots(block: StatBlock): Record<number, { max: number; used: number }> {
  const text = block.traits.map((t) => `${t.name}. ${t.desc}`).join('\n');
  return parseSpellSlots(text);
}

export interface AddCreaturesOptions {
  quantity: number; // 1–12
  hpMode: HpRollMode;
  nameOverride?: string;
  hpOverride?: number;
  /**
   * Hit points the DM typed on the way in — a number they rolled at the table,
   * or an expression to roll here. Outranks `hpOverride` and `hpMode`, and a
   * `rolled` entry is rolled once per copy so a pack is not eight clones.
   */
  hpEntry?: HpEntry;
}

/** Build combatants from a stat block (embedded copy — frozen vs later sync). */
export function buildCombatantsFromStatBlock(
  block: StatBlock,
  opts: AddCreaturesOptions,
): Combatant[] {
  const quantity = Math.min(12, Math.max(1, Math.floor(opts.quantity)));
  const baseName = opts.nameOverride?.trim() || block.name;
  const groupKey = quantity > 1 ? newId() : undefined;
  const pf2ePerception = block.pf2e?.perception ?? null;

  const combatants: Combatant[] = [];
  for (let i = 0; i < quantity; i++) {
    const suffix = quantity > 1 ? ` ${SUFFIXES[i] ?? String(i + 1)}` : '';
    const fallback =
      opts.hpOverride != null ? opts.hpOverride : rollHp(block, opts.hpMode);
    const hp =
      opts.hpEntry && opts.hpEntry.kind !== 'default'
        ? resolveHpEntry(opts.hpEntry, fallback)
        : fallback;

    /*
     * Deep embed — the fight is immune to mid-session sync.
     *
     * The portrait is the one thing that does not get embedded: it is an id
     * into the portrait store, so it resolves to the same bytes either way,
     * and copying it per combatant meant a pack of eight carried eight
     * references (and, before the store existed, eight base64 copies) of one
     * image into localStorage. Any legacy inline data URL is dropped here too.
     */
    const embedded: StatBlock = structuredClone(block);
    embedded.portraitDataUrl = undefined;
    if (!embedded.portraitId && !block.portraitDataUrl) {
      embedded.portraitId = autoAssignPortraitId({
        name: block.name,
        type: block.type,
        kind: 'monster',
      });
    }

    combatants.push(
      createCombatant({
        name: `${baseName}${suffix}`,
        kind: 'npc',
        groupKey,
        initiative: null,
        dex: block.abilities.dex,
        initiativeBonus: block.initiativeBonus,
        ac: block.ac,
        hp,
        maxHp: hp,
        tempHp: 0,
        perception: pf2ePerception ?? undefined,
        limitedUses: hydrateLimitedUses(block),
        legendaryActions: hydrateLegendaryActions(block),
        legendaryResistance: hydrateLegendaryResistance(block),
        spellSlots: hydrateSpellSlots(block),
        statBlock: embedded,
      }),
    );
  }
  return combatants;
}

/** Average HP helper exposed for UI preview. */
export function previewAverageHp(block: StatBlock): number {
  if (!block.hitDice) return block.hpAvg;
  try {
    return Math.floor(averageOf(block.hitDice));
  } catch {
    return block.hpAvg;
  }
}
