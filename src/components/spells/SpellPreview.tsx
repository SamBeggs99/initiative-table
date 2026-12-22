import { useState } from 'react';
import { actionCostGlyph } from '../../lib/pf2e-actions';
import { spellLevelLabel } from '../../lib/spells';
import { formatModifier } from '../../lib/statblock-derived';
import { spellOffenseKind } from '../../lib/creature-spells';
import { castLevels, upcastAt } from '../../lib/spell-upcast';
import type { Spell } from '../../types';

const ORDINALS = ['', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th', '10th'];

/**
 * Cast this spell at a higher level and watch the dice follow.
 *
 * Only shown when the spell states a rule we can actually compute — "1d6 for
 * each slot level above 3rd" and the like. Magic Missile gains darts and Aid
 * gains flat hit points; those print their prose and no picker, because a
 * confidently wrong number on a spell sheet is worse than no number at all.
 */
function UpcastPicker({ spell }: { spell: Spell }) {
  const baseLevel = Math.max(1, spell.level);
  const [picked, setPicked] = useState<{ spellId: string; level: number }>({
    spellId: spell.id,
    level: baseLevel,
  });
  const level = picked.spellId === spell.id ? picked.level : baseLevel;

  const at = upcastAt(spell, level);
  if (!at) return null;

  const levels = castLevels(spell);
  if (levels.length < 2) return null;

  const rankWord = spell.system === 'pf2e' ? 'Rank' : 'Cast at';

  /*
   * Two shapes, because not every spell prints a number to add to.
   *
   * Fireball prints 8d6, so the headline is the whole sum and the increment
   * goes in the aside as working. Cure Wounds heals "1d8 + your modifier",
   * which is not damage and never parses, so the only honest number is what
   * the upcast adds — and repeating it in an aside would say it twice.
   */
  const total = at.total;
  const line = total ?? at.added;
  const tail = total && at.steps > 0 ? `${ORDINALS[level] ?? level} — ${at.added} over base` : null;

  return (
    <div className="mt-3 border-t border-border pt-2">
      <div
        className="flex flex-wrap items-center gap-1"
        role="group"
        aria-label="Cast level"
      >
        <span className="mr-1 text-[11px] uppercase tracking-wider text-muted">
          {rankWord}
        </span>
        {levels.map((l) => (
          <button
            key={l}
            type="button"
            aria-pressed={l === level}
            className={`pip font-mono-stats tabular-nums ${
              l === level ? 'pip-on' : ''
            }`}
            onClick={() => setPicked({ spellId: spell.id, level: l })}
          >
            {l}
          </button>
        ))}
      </div>
      {line ? (
        <p className="mt-1.5 font-mono-stats text-sm tabular-nums text-text">
          <span className="text-muted">{total ? 'Damage ' : 'Extra '}</span>
          {line}
          {at.type ? ` ${at.type}` : ''}
          {tail && <span className="ml-2 text-[11px] text-muted">{tail}</span>}
        </p>
      ) : (
        <p className="mt-1.5 text-[11px] text-muted">
          Pick a higher slot to see what it adds.
        </p>
      )}
    </div>
  );
}

export function SpellPreview({
  spell,
  hideTitle = false,
  saveDc,
  attackBonus,
}: {
  spell: Spell;
  hideTitle?: boolean;
  saveDc?: number;
  attackBonus?: number;
}) {
  const traditions = spell.pf2e?.traditions?.length
    ? spell.pf2e.traditions
    : spell.classes;
  const traits = spell.pf2e?.traits ?? [];
  const cost = spell.pf2e?.actions;
  const kind = spellOffenseKind(spell.desc);
  const emphasizeDc = kind !== 'attack';
  const emphasizeHit = kind !== 'save';

  return (
    <article className="stat-sheet h-full overflow-auto p-3 text-sm">
      <header>
        {!hideTitle && (
          <h3 className="sheet-title text-2xl leading-tight">{spell.name}</h3>
        )}
        <p className="text-xs italic text-muted">
          {spellLevelLabel(spell)} {spell.school}
          {spell.ritual ? ' (ritual)' : ''}
          {spell.concentration ? ' · concentration' : ''}
        </p>
        {traits.length > 0 && (
          <p className="mt-1 text-[11px] text-muted">{traits.join(' · ')}</p>
        )}
      </header>

      {(saveDc != null || attackBonus != null) && (
        <div className="mt-2 flex flex-wrap items-end gap-x-4 gap-y-1">
          {saveDc != null && (
            <span
              className={
                emphasizeDc ? 'vital-pair' : 'text-[11px] tabular-nums text-muted'
              }
            >
              Spell DC{' '}
              {emphasizeDc ? <b>{saveDc}</b> : <span>{saveDc}</span>}
            </span>
          )}
          {attackBonus != null && (
            <span
              className={
                emphasizeHit ? 'vital-pair' : 'text-[11px] tabular-nums text-muted'
              }
            >
              Attack{' '}
              {emphasizeHit ? (
                <b>{formatModifier(attackBonus)}</b>
              ) : (
                <span>{formatModifier(attackBonus)}</span>
              )}
            </span>
          )}
        </div>
      )}

      <dl className="mt-2 space-y-0.5 font-mono-stats text-xs tabular-nums">
        <div>
          <span className="text-muted">Casting </span>
          <span className="text-text">
            {cost != null && (
              <span className="mr-1 text-accent" title={`${cost} action`}>
                {actionCostGlyph(cost)}
              </span>
            )}
            {spell.castingTime}
          </span>
        </div>
        <div>
          <span className="text-muted">Range </span>
          <span className="text-text">{spell.range || '—'}</span>
        </div>
        {spell.components && (
          <div>
            <span className="text-muted">Components </span>
            <span className="text-text">{spell.components}</span>
          </div>
        )}
        <div>
          <span className="text-muted">Duration </span>
          <span className="text-text">{spell.duration || '—'}</span>
        </div>
        {traditions.length > 0 && (
          <div>
            <span className="text-muted">
              {spell.system === 'pf2e' ? 'Traditions ' : 'Lists '}
            </span>
            <span className="text-text">{traditions.join(', ')}</span>
          </div>
        )}
      </dl>

      <p className="mt-3 whitespace-pre-wrap text-sm text-text">{spell.desc}</p>
      <UpcastPicker spell={spell} />
      {(spell.higherLevel || spell.pf2e?.heighten) && (
        <p className="mt-2 text-sm text-muted">
          <span className="font-semibold text-text">
            {spell.system === 'pf2e' ? 'Heightened. ' : 'At Higher Levels. '}
          </span>
          {spell.higherLevel || spell.pf2e?.heighten}
        </p>
      )}
      <p className="mt-3 text-[10px] uppercase tracking-wider text-muted">
        {spell.source}
      </p>
    </article>
  );
}
