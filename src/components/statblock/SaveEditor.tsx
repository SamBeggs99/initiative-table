import { formatModifier } from '../../lib/statblock-derived';
import { saveRows, setSave } from '../../lib/statblock-saves';
import type { StatBlock, System } from '../../types';
import { NullableNumberField } from '../ui/NumberField';

/**
 * The printed saving throws, as a row of boxes.
 *
 * Blank is the meaningful default: most monsters print no save for most
 * abilities, and the roll derives one from the ability modifier. So an empty
 * box shows that derived number as its placeholder — the DM can see what they
 * are overriding before they override it — and clearing a box hands the save
 * back to the modifier rather than pinning it to zero.
 */
export function SaveEditor({
  block,
  system,
  onChange,
  label = 'Saving throws',
  hint = true,
}: {
  block: StatBlock;
  system: System;
  onChange: (next: StatBlock) => void;
  label?: string;
  hint?: boolean;
}) {
  const rows = saveRows(block, system);

  return (
    <section className="space-y-1.5">
      <h3 className="text-xs font-semibold uppercase tracking-wider text-muted">
        {label}
      </h3>
      {hint && (
        <p className="text-[11px] leading-snug text-muted">
          The number the sheet prints, not a bonus on top of it. Leave a box
          empty to roll the ability modifier instead — the faint number is what
          that would be.
        </p>
      )}
      <div
        className={`grid gap-1 ${
          rows.length === 3 ? 'grid-cols-3' : 'grid-cols-3 sm:grid-cols-6'
        }`}
      >
        {rows.map((row) => (
          <div key={row.ability} className="text-center text-xs text-muted">
            <label htmlFor={`save-${row.ability}`}>{row.label}</label>
            <NullableNumberField
              id={`save-${row.ability}`}
              min={-20}
              max={40}
              className="field mt-0.5 w-full px-1 py-1 text-center font-mono-stats tabular-nums"
              placeholder={formatModifier(row.derived)}
              value={row.value}
              onChange={(next) => onChange(setSave(block, row.ability, next))}
              aria-label={`${row.label} save`}
            />
          </div>
        ))}
      </div>
    </section>
  );
}
