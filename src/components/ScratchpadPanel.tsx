import { useRef, useState } from 'react';
import {
  evaluateScratch,
  parseScratchLine,
  scratchTotal,
  useScratchpad,
  type ScratchLine,
} from '../lib/scratchpad';
import { newId } from '../lib/uuid';

function fmt(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/0+$/, '');
}

/**
 * An adding-machine tape for hand-rolled dice. Type what the dice show and
 * press Enter; each line keeps its sum and the tape keeps the running total.
 */
export function ScratchpadPanel() {
  const [lines, setLines] = useScratchpad();
  const [draft, setDraft] = useState('');
  const [cleared, setCleared] = useState<ScratchLine[] | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const tapeRef = useRef<HTMLOListElement>(null);

  const { label, expr } = parseScratchLine(draft);
  const preview = expr ? evaluateScratch(expr) : null;
  const unreadable = expr !== '' && preview == null;
  const total = scratchTotal(lines);

  const commit = () => {
    if (preview == null) return;
    setLines([...lines, { id: newId(), label, expr, value: preview }]);
    setCleared(null);
    setDraft('');
    // Keep the newest line in view, the way a tape feeds out.
    requestAnimationFrame(() => {
      const el = tapeRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    });
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <ol
        ref={tapeRef}
        className="min-h-0 flex-1 space-y-0.5 overflow-auto font-mono-stats text-xs tabular-nums"
        aria-label="Scratchpad lines"
      >
        {lines.length === 0 ? (
          <li className="text-[11px] leading-relaxed text-muted">
            Type what the dice show and press Enter.
            <br />
            <span className="text-text/80">4 6 3 5</span> adds up ·{' '}
            <span className="text-text/80">fire: 3 5 6</span> labels it ·{' '}
            <span className="text-text/80">(4+6)*2</span> works too.
          </li>
        ) : (
          lines.map((l) => (
            <li
              key={l.id}
              className="group flex items-baseline gap-2 rounded px-1.5 py-0.5 hover:bg-panel-2"
            >
              <span className="min-w-0 flex-1 truncate text-muted" title={l.label ? `${l.label}: ${l.expr}` : l.expr}>
                {l.label && <span className="mr-1 text-text/80">{l.label}</span>}
                {l.expr}
              </span>
              <span className="shrink-0 font-semibold text-text">{fmt(l.value)}</span>
              <button
                type="button"
                className="btn btn-ghost btn-sm shrink-0 opacity-0 hover:text-damage focus:opacity-100 group-hover:opacity-100"
                onClick={() => setLines(lines.filter((x) => x.id !== l.id))}
                aria-label={`Remove ${l.label || l.expr}`}
                title="Remove this line"
              >
                ×
              </button>
            </li>
          ))
        )}
      </ol>

      <div className="flex items-baseline justify-between gap-2 border-t border-border pt-2">
        <div className="font-mono-stats tabular-nums" aria-live="polite">
          <span className="text-[11px] uppercase tracking-wide text-muted">Total </span>
          <span className="text-xl font-bold text-text">{fmt(total)}</span>
          {lines.length > 0 && (
            <span className="ml-2 text-[11px] text-muted" title="Half, rounded down (a made save)">
              ½ {fmt(Math.floor(total / 2))}
            </span>
          )}
        </div>
        {cleared ? (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => {
              setLines(cleared);
              setCleared(null);
            }}
          >
            Undo clear
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={lines.length === 0}
            onClick={() => {
              setCleared(lines);
              setLines([]);
              inputRef.current?.focus();
            }}
            title="Start a fresh tape"
          >
            Clear
          </button>
        )}
      </div>

      <form
        className="relative"
        onSubmit={(e) => {
          e.preventDefault();
          commit();
        }}
      >
        <input
          ref={inputRef}
          className="field w-full pr-14 font-mono-stats tabular-nums"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && draft) {
              e.stopPropagation();
              setDraft('');
            } else if (e.key === 'ArrowUp' && !draft && lines.length > 0) {
              // Bring the last line back to fix a typo or re-add it.
              e.preventDefault();
              const last = lines[lines.length - 1]!;
              setDraft(last.label ? `${last.label}: ${last.expr}` : last.expr);
            }
          }}
          placeholder="4 6 3 + 5  ⏎"
          aria-label="Add a line to the scratchpad"
          aria-invalid={unreadable || undefined}
          inputMode="text"
          autoComplete="off"
          spellCheck={false}
        />
        <span
          className={`pointer-events-none absolute inset-y-0 right-2 flex items-center font-mono-stats text-xs tabular-nums ${
            unreadable ? 'text-damage' : 'text-muted'
          }`}
          aria-hidden
        >
          {unreadable ? '?' : preview != null ? `= ${fmt(preview)}` : ''}
        </span>
      </form>
    </div>
  );
}
