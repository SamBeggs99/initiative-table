import { useMemo, useRef, useState } from 'react';
import {
  describeHpEntry,
  parseHpEntry,
  type HpEntry,
} from '../../lib/hp-entry';
import { previewAverageHp } from '../../lib/bestiary/add-to-combat';
import type { StatBlock, System } from '../../types';
import { Modal } from '../ui/Modal';
import { NumberField } from '../ui/NumberField';
import { SaveEditor } from '../statblock/SaveEditor';

export interface AddToCombatResult {
  /** The block as edited here — saves and initiative bonus already applied. */
  block: StatBlock;
  quantity: number;
  hpEntry: HpEntry;
  nameOverride?: string;
}

/**
 * The last stop before a creature hits the board.
 *
 * Everything here is a per-fight decision that the catalog entry should not
 * have to carry: the hit points this one rolled, a save this particular
 * cultist took a feat for, a name for the one the party will remember. The
 * bestiary record is untouched — `buildCombatantsFromStatBlock` deep-clones
 * what it is handed, so these edits live and die with the fight.
 */
export function AddToCombatDialog({
  creature,
  system,
  defaultQuantity,
  onAdd,
  onClose,
}: {
  creature: StatBlock;
  system: System;
  defaultQuantity: number;
  onAdd: (result: AddToCombatResult) => void;
  onClose: () => void;
}) {
  const [block, setBlock] = useState<StatBlock>(creature);
  const [quantity, setQuantity] = useState(defaultQuantity);
  const [name, setName] = useState('');
  const [hpText, setHpText] = useState('');
  const hpRef = useRef<HTMLInputElement>(null);

  const hpEntry = useMemo(() => parseHpEntry(hpText), [hpText]);
  const avg = previewAverageHp(creature);

  const submit = () => {
    if (!hpEntry) return;
    onAdd({
      block,
      quantity,
      hpEntry,
      nameOverride: name.trim() || undefined,
    });
  };

  return (
    <Modal
      title={`Add ${creature.name}`}
      size="md"
      onClose={onClose}
      initialFocusRef={hpRef}
      footer={
        <>
          <button type="button" className="btn btn-sm btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-sm btn-accent"
            disabled={!hpEntry}
            onClick={submit}
          >
            Add{quantity > 1 ? ` ×${quantity}` : ''} to combat
          </button>
        </>
      }
    >
      <div
        className="space-y-3"
        onKeyDown={(e) => {
          if (e.key === 'Enter' && hpEntry) {
            e.preventDefault();
            submit();
          }
        }}
      >
        <div className="grid grid-cols-2 gap-2">
          <label className="block text-xs text-muted">
            Hit points
            <input
              ref={hpRef}
              className="field mt-0.5 w-full py-1 font-mono-stats text-sm tabular-nums"
              placeholder={creature.hitDice || String(avg)}
              value={hpText}
              onChange={(e) => setHpText(e.target.value)}
              aria-label="Hit points — a number you rolled, or dice to roll"
              aria-invalid={hpEntry == null}
            />
          </label>
          <label className="block text-xs text-muted">
            Quantity
            <NumberField
              min={1}
              max={12}
              className="field mt-0.5 w-full py-1 font-mono-stats text-sm tabular-nums"
              value={quantity}
              onChange={(n) => setQuantity(Math.min(12, Math.max(1, n || 1)))}
            />
          </label>
        </div>
        <p
          className={`text-[11px] leading-snug ${
            hpEntry == null ? 'text-damage' : 'text-muted'
          }`}
        >
          {describeHpEntry(hpEntry, quantity)}
          {hpEntry?.kind === 'default' && (
            <>
              {' '}
              Type a number you rolled at the table, or dice like{' '}
              <span className="text-text">{creature.hitDice || '4d8+4'}</span> to
              roll here.
            </>
          )}
        </p>

        <div className="grid grid-cols-2 gap-2">
          <label className="block text-xs text-muted">
            Name on the board
            <input
              className="field mt-0.5 w-full py-1 text-sm"
              placeholder={creature.name}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label className="block text-xs text-muted">
            Initiative bonus
            <NumberField
              min={-10}
              max={20}
              allowEmpty
              className="field mt-0.5 w-full py-1 font-mono-stats text-sm tabular-nums"
              value={block.initiativeBonus ?? 0}
              onChange={(n) =>
                setBlock((b) => ({
                  ...b,
                  initiativeBonus: n === 0 ? undefined : n,
                }))
              }
              aria-label="Initiative bonus on top of the Dex modifier"
            />
          </label>
        </div>
        <p className="text-[11px] leading-snug text-muted">
          Added to the Dex modifier when initiative is rolled. Leave it empty for
          a creature that just rolls Dex.
        </p>

        <SaveEditor
          block={block}
          system={system}
          onChange={setBlock}
          hint={false}
        />
        <p className="text-[11px] leading-snug text-muted">
          The number the sheet prints, not a bonus on top of it. Empty rolls the
          ability modifier — the faint number is what that would be. These apply
          to this fight only.
        </p>
      </div>
    </Modal>
  );
}
