import { useRef, useState } from 'react';
import { Grid2x2, Sparkles, Upload, X } from 'lucide-react';
import { readPortraitBlob } from '../../lib/portrait';
import {
  autoAssignPortraitId,
  PORTRAIT_BANK,
  type PortraitCategory,
  type PortraitHint,
} from '../../lib/portrait-bank';
import { putPortrait } from '../../lib/portrait-store';
import { usePortraitUrl } from './usePortraitUrl';

export function PortraitThumb({
  src,
  portraitId,
  alt,
  size = 'sm',
  className = '',
}: {
  /** Legacy data URL. Used only when there is no `portraitId`. */
  src?: string | null;
  /** Id in the portrait store or built-in `bank:*` portrait bank. */
  portraitId?: string;
  alt: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}) {
  const url = usePortraitUrl(portraitId, src);
  if (!url) return null;
  const dim =
    size === 'xs'
      ? 'h-6 w-6'
      : size === 'sm'
        ? 'h-8 w-8'
        : size === 'md'
          ? 'h-12 w-12'
          : 'h-16 w-16';
  return (
    <img
      src={url}
      alt={alt}
      className={`portrait-thumb ${dim} ${className}`}
      draggable={false}
      referrerPolicy="no-referrer"
    />
  );
}

/**
 * Curated dark-fantasy headshot bank grid. Clicking a tile selects a `bank:*`
 * portrait id immediately with zero storage cost.
 */
export function PortraitBankGrid({
  selectedId,
  onSelect,
  autoHint,
  compact = false,
}: {
  selectedId?: string;
  onSelect: (portraitId: string) => void;
  autoHint?: PortraitHint;
  compact?: boolean;
}) {
  const [filter, setFilter] = useState<'all' | PortraitCategory>('all');
  const items =
    filter === 'all'
      ? PORTRAIT_BANK
      : PORTRAIT_BANK.filter((entry) => entry.category === filter);

  return (
    <div className="space-y-2 rounded-lg border border-border/80 bg-surface/75 p-2.5">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="inline-flex flex-wrap items-center gap-0.5 rounded-md border border-border/70 bg-panel-2/60 p-0.5 text-[10px]">
          {(
            [
              ['all', `All (${PORTRAIT_BANK.length})`],
              ['undead', 'Undead'],
              ['monster', 'Monsters'],
              ['ancestry', 'Ancestries'],
              ['character', 'Classes'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setFilter(id)}
              className={`rounded px-1.5 py-0.5 font-medium transition-colors ${
                filter === id
                  ? 'bg-accent/18 text-accent'
                  : 'text-muted hover:text-text'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        {autoHint && (
          <button
            type="button"
            className="btn btn-sm btn-ghost gap-1 px-1.5 text-[10px] text-accent"
            title="Auto-match a headshot from the bank based on name, ancestry & type"
            onClick={() => onSelect(autoAssignPortraitId(autoHint))}
          >
            <Sparkles size={11} aria-hidden />
            Auto
          </button>
        )}
      </div>

      <div
        className={`grid max-h-60 gap-1.5 overflow-y-auto pr-0.5 ${
          compact ? 'grid-cols-6' : 'grid-cols-4 sm:grid-cols-6'
        }`}
      >
        {items.map((entry) => {
          const active = selectedId === entry.id;
          return (
            <button
              key={entry.id}
              type="button"
              onClick={() => onSelect(entry.id)}
              title={`${entry.label} — ${entry.subtitle}`}
              aria-label={`Select ${entry.label} headshot`}
              aria-pressed={active}
              className={`group relative overflow-hidden rounded-md border transition-all ${
                active
                  ? 'border-accent ring-2 ring-accent/45'
                  : 'border-border/80 hover:border-accent/60'
              }`}
            >
              <img
                src={entry.url}
                alt={entry.label}
                className="aspect-square w-full object-cover transition-transform duration-200 group-hover:scale-105"
                draggable={false}
                referrerPolicy="no-referrer"
              />
              {!compact && (
                <span className="pointer-events-none absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-black/90 via-black/55 to-transparent px-1 pt-2.5 pb-0.5 text-center text-[9px] font-medium text-white/95">
                  {entry.shortLabel}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Compact upload / headshot-bank / clear control for creature, PC, and NPC
 * portraits.
 *
 * Custom uploads write into the portrait store (Dexie) and pass a content-hash
 * id; built-in bank headshots pass a zero-byte `bank:*` id.
 */
export function PortraitField({
  value,
  portraitId,
  onChange,
  label = 'Portrait',
  size = 'md',
  autoHint,
}: {
  /** Legacy data URL on an un-migrated record; shown when there is no id. */
  value?: string;
  portraitId?: string;
  onChange: (nextId: string | undefined) => void;
  label?: string;
  size?: 'sm' | 'md' | 'lg';
  /** Optional name/type hint enabling one-click auto headshot matching. */
  autoHint?: PortraitHint;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [bankOpen, setBankOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const effectiveId =
    portraitId ?? (!value && autoHint ? autoAssignPortraitId(autoHint) : undefined);
  const url = usePortraitUrl(effectiveId, value);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const result = await readPortraitBlob(file);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      onChange(await putPortrait(result.blob));
      setBankOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save portrait.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2">
      <span className="block text-xs text-muted">{label}</span>
      <div className="flex items-center gap-3">
        <div
          className={`portrait-frame flex shrink-0 items-center justify-center overflow-hidden ${
            size === 'sm' ? 'h-12 w-12' : size === 'lg' ? 'h-20 w-20' : 'h-16 w-16'
          }`}
        >
          {url ? (
            <img
              src={url}
              alt=""
              className="h-full w-full object-cover"
              draggable={false}
              referrerPolicy="no-referrer"
            />
          ) : (
            <span className="text-[10px] text-muted">None</span>
          )}
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <input
            ref={inputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              void pick(file);
            }}
          />
          <button
            type="button"
            className={`btn btn-sm ${bankOpen ? 'btn-on' : 'btn-accent'}`}
            onClick={() => setBankOpen((open) => !open)}
          >
            <Grid2x2 size={12} aria-hidden />
            {bankOpen ? 'Hide bank' : 'Headshot bank'}
          </button>
          <button
            type="button"
            className="btn btn-sm"
            disabled={busy}
            onClick={() => inputRef.current?.click()}
          >
            <Upload size={11} aria-hidden />
            {busy ? 'Working…' : 'Upload'}
          </button>
          {(portraitId || value) && (
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              disabled={busy}
              onClick={() => {
                setError(null);
                onChange(undefined);
              }}
              title="Clear custom portrait"
            >
              <X size={11} aria-hidden />
              Reset
            </button>
          )}
          <span className="w-full text-[10px] text-muted">
            Pick a built-in headshot or upload JPEG / PNG / WebP
          </span>
        </div>
      </div>

      {bankOpen && (
        <PortraitBankGrid
          selectedId={effectiveId}
          autoHint={autoHint}
          onSelect={(id) => {
            setError(null);
            onChange(id);
          }}
        />
      )}
      {error && <p className="text-[11px] text-damage">{error}</p>}
    </div>
  );
}
