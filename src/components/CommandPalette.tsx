import { useEffect, useMemo, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import { getCreatureById, searchCreatures } from '../lib/bestiary';
import { getSpellById, searchSpells } from '../lib/spells';
import {
  executePaletteIntent,
  parsePaletteInput,
  type PaletteContext,
  type PaletteIntent,
} from '../lib/palette';
import { getSystemAdapter } from '../systems';
import { selectActiveCampaign, selectActiveCombat, useStore } from '../store';
import type { Spell, StatBlock } from '../types';
import { StatBlockPreview } from './statblock/StatBlockPreview';
import { SpellPreview } from './spells/SpellPreview';
import { HpFieldLegend } from './combat/HpFieldLegend';
import { useDialog } from './ui/useDialog';

export function CommandPalette({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const dialog = useDialog({ onClose, active: open, initialFocusRef: inputRef });
  const [prevOpen, setPrevOpen] = useState(open);
  const [text, setText] = useState('');
  const [creaturesResult, setCreaturesResult] = useState<{
    key: string;
    items: { id: string; name: string }[];
  }>({ key: '', items: [] });
  const [spellsResult, setSpellsResult] = useState<{
    key: string;
    items: { id: string; name: string }[];
  }>({ key: '', items: [] });
  const [status, setStatus] = useState<string | null>(null);
  const [previewBlock, setPreviewBlock] = useState<StatBlock | null>(null);
  const [previewSpell, setPreviewSpell] = useState<Spell | null>(null);

  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setText('');
      setStatus(null);
      setPreviewBlock(null);
      setPreviewSpell(null);
    }
  }

  const campaign = useStore(selectActiveCampaign);
  const combat = useStore(selectActiveCombat);
  const system = campaign?.system ?? 'dnd5e';
  const campaignId = campaign?.id;
  const form = getSystemAdapter(system).statBlockForm;

  const baseCreatureQuery =
    text.trim().match(/^\d+\s+(.+)$/)?.[1] ??
    (text.trim().includes(' ') ? '' : text.trim());
  const baseSpellQuery = /^spell(?:s)?\s+/i.test(text)
    ? text.trim().replace(/^spell(?:s)?\s+/i, '').trim()
    : '';

  const creatureKey =
    open && campaignId && baseCreatureQuery
      ? `${campaignId}:${system}:${baseCreatureQuery}`
      : '';
  const spellKey =
    open && campaignId && baseSpellQuery
      ? `${campaignId}:${system}:${baseSpellQuery}`
      : '';

  const creatures = useMemo(
    () => (creatureKey && creaturesResult.key === creatureKey ? creaturesResult.items : []),
    [creatureKey, creaturesResult],
  );
  const spells = useMemo(
    () => (spellKey && spellsResult.key === spellKey ? spellsResult.items : []),
    [spellKey, spellsResult],
  );

  const ctx: PaletteContext = useMemo(
    () => ({
      combatants: combat.combatants,
      party: campaign?.party ?? [],
      npcs: campaign?.npcs ?? [],
      trackers: campaign?.trackers ?? [],
      creatures,
      spells,
    }),
    [combat.combatants, campaign, creatures, spells],
  );

  const intent: PaletteIntent = useMemo(
    () => parsePaletteInput(text, ctx),
    [text, ctx],
  );

  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => inputRef.current?.focus(), 0);
    return () => window.clearTimeout(t);
  }, [open]);

  const creatureQuery =
    intent.type === 'add-creatures' ? intent.query : baseCreatureQuery;
  const spellQuery =
    intent.type === 'open-spell' ? intent.query : baseSpellQuery;
  const activeCreatureKey =
    open && campaignId && creatureQuery
      ? `${campaignId}:${system}:${creatureQuery}`
      : '';
  const activeSpellKey =
    open && campaignId && spellQuery
      ? `${campaignId}:${system}:${spellQuery}`
      : '';

  // Async creature fuzzy for add / bare-name intents
  useEffect(() => {
    if (!open || !campaignId || !creatureQuery) return;
    let cancelled = false;
    const handle = window.setTimeout(async () => {
      const hits = await searchCreatures({
        system,
        campaignId,
        query: creatureQuery,
        limit: 8,
      });
      if (cancelled) return;
      const next = hits.map((h) => ({
        id: h.creature.id,
        name: h.creature.name,
      }));
      setCreaturesResult((prev) =>
        prev.key === activeCreatureKey &&
        prev.items.length === next.length &&
        prev.items.every((c, i) => c.id === next[i]?.id)
          ? prev
          : { key: activeCreatureKey, items: next },
      );
    }, 80);

    return () => {
      cancelled = true;
      window.clearTimeout(handle);
    };
  }, [open, campaignId, system, creatureQuery, activeCreatureKey]);

  useEffect(() => {
    if (!open || !campaignId || !spellQuery) return;
    let cancelled = false;
    const handle = window.setTimeout(async () => {
      const hits = await searchSpells({
        system,
        campaignId,
        query: spellQuery,
      });
      if (cancelled) return;
      const next = hits.slice(0, 8).map((h) => ({ id: h.spell.id, name: h.spell.name }));
      setSpellsResult((prev) =>
        prev.key === activeSpellKey &&
        prev.items.length === next.length &&
        prev.items.every((s, i) => s.id === next[i]?.id)
          ? prev
          : { key: activeSpellKey, items: next },
      );
    }, 80);
    return () => {
      cancelled = true;
      window.clearTimeout(handle);
    };
  }, [open, campaignId, system, spellQuery, activeSpellKey]);

  const run = async () => {
    const store = useStore.getState();
    const result = await executePaletteIntent(intent, store);
    setStatus(result.message);
    if (result.openStatBlock) {
      const { source, id } = result.openStatBlock;
      if (source === 'creature') {
        const block = await getCreatureById(id);
        setPreviewBlock(block ?? null);
      } else if (source === 'combatant') {
        const c = store.getActiveCombat().combatants.find((x) => x.id === id);
        setPreviewBlock(c?.statBlock ?? null);
      } else if (source === 'npc') {
        const npc = store.getActiveCampaign()?.npcs.find((n) => n.id === id);
        setPreviewBlock(npc?.statBlock ?? null);
        if (!npc?.statBlock) {
          setStatus(`${result.message} — no stat block on this NPC yet`);
        }
      }
      return;
    }
    if (result.openSpell) {
      const spell = await getSpellById(result.openSpell.id);
      setPreviewSpell(spell ?? null);
      setPreviewBlock(null);
      if (!spell) setStatus(`${result.message} — spell not in catalog`);
      return;
    }
    if (result.ok) onClose();
  };

  if (!open) return null;

  const suggestions =
    intent.type === 'unknown' || intent.type === 'ambiguous'
      ? intent.suggestions
      : intent.type === 'open-spell'
        ? spells.map((s) => s.name)
        : creatures.map((c) => c.name);

  return (
    <div {...dialog}
      className="modal-backdrop-in fixed inset-0 z-[60] flex items-start justify-center bg-black/70 backdrop-blur-sm p-4 pt-[12vh]"
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="card modal-panel-in w-full max-w-xl overflow-hidden shadow-2xl">
        <div className="flex items-center gap-2.5 border-b border-border px-3.5 py-2.5">
          <Search size={16} className="shrink-0 text-accent" aria-hidden />
          <input
            ref={inputRef}
            className="w-full bg-transparent text-base text-text outline-none placeholder:text-muted"
            placeholder="4 goblins · spell fireball · dmg kael 14 · next"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setStatus(null);
              setPreviewBlock(null);
              setPreviewSpell(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void run();
              }
            }}
          />
          {text && (
            <button
              type="button"
              className="shrink-0 rounded p-1 text-muted hover:bg-panel-2 hover:text-text"
              aria-label="Clear command"
              onClick={() => {
                setText('');
                inputRef.current?.focus();
              }}
            >
              <X size={14} aria-hidden />
            </button>
          )}
        </div>

        <div className="border-b border-border bg-surface/50 px-3 py-2 text-sm">
          <span className="section-title mr-1">Preview</span>
          <span
            className={
              intent.runnable ? 'text-accent' : 'text-muted'
            }
          >
            {intent.preview}
          </span>
          {status && (
            <p className="mt-1 text-xs text-muted">{status}</p>
          )}
        </div>

        {(intent.type === 'empty' || intent.type === 'help') && (
          <div className="max-h-72 space-y-3 overflow-auto px-3 py-2">
            <HpFieldLegend />
            <section>
              <h3 className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted">
                Palette
              </h3>
              <ul className="space-y-1 text-sm">
                <li className="flex justify-between gap-4">
                  <kbd className="chip font-mono-stats shrink-0">4 goblins</kbd>
                  <span className="text-right text-muted">Add from the bestiary</span>
                </li>
                <li className="flex justify-between gap-4">
                  <kbd className="chip font-mono-stats shrink-0">dmg kael 14</kbd>
                  <span className="text-right text-muted">Damage a combatant</span>
                </li>
                <li className="flex justify-between gap-4">
                  <kbd className="chip font-mono-stats shrink-0">heal grix 8</kbd>
                  <span className="text-right text-muted">Heal a combatant</span>
                </li>
                <li className="flex justify-between gap-4">
                  <kbd className="chip font-mono-stats shrink-0">spell fireball</kbd>
                  <span className="text-right text-muted">Open a spell</span>
                </li>
                <li className="flex justify-between gap-4">
                  <kbd className="chip font-mono-stats shrink-0">next</kbd>
                  <span className="text-right text-muted">Advance the turn</span>
                </li>
              </ul>
            </section>
          </div>
        )}

        {suggestions.length > 0 && (
          <ul className="max-h-40 overflow-auto px-1 py-1 text-sm">
            {suggestions.map((s) => (
              <li key={s}>
                <button
                  type="button"
                  className="w-full rounded px-2 py-1.5 text-left text-muted hover:bg-panel-2 hover:text-text"
                  onClick={() => {
                    // If it's a creature name suggestion for add, fill it
                    if (intent.type === 'add-creatures' && /^\d+\s+/.test(text)) {
                      const qty = text.match(/^(\d+)/)?.[1] ?? '1';
                      setText(`${qty} ${s}`);
                    } else if (s.startsWith('Add') || s.startsWith('Open') || s.startsWith('Deal')) {
                      /* ambiguous previews — ignore fill */
                    } else {
                      setText(s);
                    }
                    inputRef.current?.focus();
                  }}
                >
                  {s}
                </button>
              </li>
            ))}
          </ul>
        )}

        {previewSpell && (
          <div className="max-h-64 overflow-auto border-t border-border p-2">
            <SpellPreview spell={previewSpell} />
          </div>
        )}

        {previewBlock && (
          <div className="max-h-64 overflow-auto border-t border-border p-2">
            <StatBlockPreview block={previewBlock} form={form} />
          </div>
        )}

        <div className="border-t border-border px-3 py-1.5 text-[10px] text-muted">
          Enter runs · Esc closes · Ctrl+K · type help for this legend
        </div>
      </div>
    </div>
  );
}
