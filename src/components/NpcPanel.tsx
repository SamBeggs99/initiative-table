import { useMemo, useState, type CSSProperties } from 'react';
import {
  ClipboardPaste,
  FileJson,
  Plus,
  Search,
  Swords,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { lazyRetry } from '../lib/lazy-retry';
const CreatureEditor = lazyRetry(() =>
  import('./statblock/CreatureEditor').then((m) => ({
    default: m.CreatureEditor,
  })),
);
import { hueHex, npcHueId } from '../lib/identity';
import {
  blankCharacterNpc,
  importNpcJson,
  npcFromPaste,
  npcFromStatBlock,
  searchNpcs,
  statNpc,
  woundedLabel,
} from '../lib/npc';
import { blankStatBlock } from '../lib/statblock-derived';
import { useStore } from '../store';
import type { NpcRecord, StatBlock, System } from '../types';
import { ConfirmDialog } from './ui/AskDialog';
import { LazyOverlay } from './ui/LazyOverlay';
import { autoAssignPortraitId } from '../lib/portrait-bank';
import { PortraitField, PortraitThumb } from './ui/Portrait';
import { NumberField } from './ui/NumberField';
import { useDialog } from './ui/useDialog';

type CreateMode = 'paste' | 'json' | 'manual-character' | 'manual-statted' | null;

function tagsFromInput(raw: string): string[] {
  return raw
    .split(/[,;]/)
    .map((t) => t.trim())
    .filter(Boolean);
}

export function NpcQuickEditor({
  npc,
  system,
  campaignId,
  onSave,
  onCancel,
  review,
}: {
  npc: NpcRecord;
  system: System;
  campaignId: string;
  onSave: (npc: NpcRecord) => void;
  onCancel: () => void;
  review?: { unparsed: string[]; confidenceNotes: string[]; warnings: string[] };
}) {
  const dialog = useDialog({ onClose: onCancel });
  const [draft, setDraft] = useState<NpcRecord>(() => structuredClone(npc));
  const [tagText, setTagText] = useState(npc.tags.join(', '));
  const [blockEditor, setBlockEditor] = useState(false);

  const patch = (p: Partial<NpcRecord>) => setDraft((d) => ({ ...d, ...p }));
  const patchBlock = (p: Partial<StatBlock>) =>
    setDraft((d) =>
      d.statBlock ? { ...d, statBlock: { ...d.statBlock, ...p } } : d,
    );

  const setHp = (current: number, max: number) => {
    patch({
      persistentHp: { current: Math.max(0, current), max: Math.max(1, max) },
    });
    if (draft.statBlock) {
      patchBlock({ hpAvg: Math.max(1, max) });
    }
  };

  const block = draft.statBlock;
  const canDo = block
    ? [
        { one: 'action', many: 'actions', n: block.actions.length },
        {
          one: 'bonus action',
          many: 'bonus actions',
          n: block.bonusActions.length,
        },
        { one: 'reaction', many: 'reactions', n: block.reactions.length },
        {
          one: 'legendary action',
          many: 'legendary actions',
          n: block.legendaryActions.length,
        },
        { one: 'trait', many: 'traits', n: block.traits.length },
        { one: 'spell', many: 'spells', n: block.spellRefs?.length ?? 0 },
      ].filter((b) => b.n > 0)
    : [];

  return (
    <div {...dialog} role="dialog" aria-modal="true" aria-label="NPC editor" className="fixed inset-0 z-40 flex items-start justify-center overflow-auto bg-black/70 backdrop-blur-sm p-4">
      <div className="my-4 w-full max-w-lg card p-4 shadow-2xl">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-text">
            {npc.id === draft.id && npc.name ? 'Edit NPC' : 'New NPC'}
          </h3>
          <button
            type="button"
            className="text-xs text-muted hover:text-text"
            onClick={onCancel}
          >
            Close
          </button>
        </div>

        {review &&
          (review.unparsed.length > 0 ||
            review.confidenceNotes.length > 0 ||
            review.warnings.length > 0) && (
            <div className="mb-3 space-y-1 rounded border border-condition/40 bg-panel-2 p-2 text-xs text-condition">
              <p className="font-semibold">Review — incomplete parse</p>
              {review.confidenceNotes.map((n) => (
                <p key={n}>{n}</p>
              ))}
              {review.warnings.map((n) => (
                <p key={n}>{n}</p>
              ))}
              {review.unparsed.length > 0 && (
                <pre className="mt-1 max-h-24 overflow-auto whitespace-pre-wrap text-[11px] text-muted">
                  {review.unparsed.join('\n')}
                </pre>
              )}
            </div>
          )}

        <div className="space-y-3 text-sm">
          <label className="block">
            <span className="text-xs text-muted">Name</span>
            <input
              className="mt-0.5 w-full rounded border border-border bg-panel-2 px-2 py-1.5 text-text"
              value={draft.name}
              onChange={(e) => patch({ name: e.target.value })}
              autoFocus
            />
          </label>

          <PortraitField
            value={draft.portraitDataUrl}
            portraitId={draft.portraitId}
            autoHint={{
              name: draft.name,
              role: draft.role,
              type: draft.statBlock?.type,
              tags: draft.tags,
              kind: draft.statBlock ? 'monster' : 'npc',
            }}
            onChange={(portraitId) => {
              setDraft((d) => ({
                ...d,
                portraitId,
                portraitDataUrl: undefined,
                statBlock: d.statBlock
                  ? { ...d.statBlock, portraitId, portraitDataUrl: undefined }
                  : d.statBlock,
              }));
            }}
          />

          <div className="flex flex-wrap gap-3 text-xs">
            <span className="rounded bg-border/50 px-2 py-0.5 text-muted">
              {draft.kind}
            </span>
            <label className="flex items-center gap-1.5 text-muted">
              <input
                type="checkbox"
                checked={draft.writeBackHp !== false && draft.kind === 'statted'}
                disabled={draft.kind !== 'statted'}
                onChange={(e) => patch({ writeBackHp: e.target.checked })}
              />
              Persistent HP (write back on combat end)
            </label>
          </div>

          {draft.kind === 'statted' && draft.statBlock && (
            <div className="grid grid-cols-3 gap-2">
              <label className="block">
                <span className="text-xs text-muted">AC</span>
                <NumberField
                  className="mt-0.5 w-full rounded border border-border bg-panel-2 px-2 py-1 font-mono-stats tabular-nums text-text"
                  value={draft.statBlock.ac}
                  onChange={(n) => patchBlock({ ac: n })}
                />
              </label>
              <label className="block">
                <span className="text-xs text-muted">HP current</span>
                <NumberField
                  className="mt-0.5 w-full rounded border border-border bg-panel-2 px-2 py-1 font-mono-stats tabular-nums text-text"
                  value={draft.persistentHp?.current ?? draft.statBlock.hpAvg}
                  onChange={(n) =>
                    setHp(
                      n,
                      draft.persistentHp?.max ?? draft.statBlock!.hpAvg,
                    )
                  }
                />
              </label>
              <label className="block">
                <span className="text-xs text-muted">HP max</span>
                <NumberField
                  className="mt-0.5 w-full rounded border border-border bg-panel-2 px-2 py-1 font-mono-stats tabular-nums text-text"
                  value={draft.persistentHp?.max ?? draft.statBlock.hpAvg}
                  onChange={(n) =>
                    setHp(
                      draft.persistentHp?.current ?? draft.statBlock!.hpAvg,
                      n || 1,
                    )
                  }
                />
              </label>
            </div>
          )}

          {draft.kind === 'character' && (
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  ['role', 'Role'],
                  ['faction', 'Faction'],
                  ['location', 'Location'],
                  ['voice', 'Voice'],
                ] as const
              ).map(([key, label]) => (
                <label key={key} className="block">
                  <span className="text-xs text-muted">{label}</span>
                  <input
                    className="mt-0.5 w-full rounded border border-border bg-panel-2 px-2 py-1 text-text"
                    value={draft[key] ?? ''}
                    onChange={(e) => patch({ [key]: e.target.value || undefined })}
                  />
                </label>
              ))}
              <label className="col-span-2 block">
                <span className="text-xs text-muted">Wants</span>
                <input
                  className="mt-0.5 w-full rounded border border-border bg-panel-2 px-2 py-1 text-text"
                  value={draft.wants ?? ''}
                  onChange={(e) => patch({ wants: e.target.value || undefined })}
                />
              </label>
              <label className="col-span-2 block">
                <span className="text-xs text-muted">Secret</span>
                <input
                  className="mt-0.5 w-full rounded border border-border bg-panel-2 px-2 py-1 text-text"
                  value={draft.secret ?? ''}
                  onChange={(e) => patch({ secret: e.target.value || undefined })}
                />
              </label>
            </div>
          )}

          <label className="block">
            <span className="text-xs text-muted">Tags (comma-separated)</span>
            <input
              className="mt-0.5 w-full rounded border border-border bg-panel-2 px-2 py-1 text-text"
              value={tagText}
              onChange={(e) => setTagText(e.target.value)}
            />
          </label>

          <label className="block">
            <span className="text-xs text-muted">Notes</span>
            <textarea
              className="mt-0.5 min-h-[72px] w-full rounded border border-border bg-panel-2 px-2 py-1 text-text"
              value={draft.notes}
              onChange={(e) => patch({ notes: e.target.value })}
            />
          </label>

          {draft.kind === 'statted' && block ? (
            <div className="rounded border border-border p-2">
              <div className="mb-1 flex items-center justify-between gap-2">
                <span className="text-xs text-muted">What they can do</span>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setBlockEditor(true)}
                >
                  Edit stat block
                </button>
              </div>
              {canDo.length > 0 ? (
                <p className="text-[11px] text-muted">
                  {canDo
                    .map((b) => `${b.n} ${b.n === 1 ? b.one : b.many}`)
                    .join(' · ')}{' '}
                  — these ride along onto the tape.
                </p>
              ) : (
                <p className="text-[11px] text-muted">
                  Nothing yet. Give them actions, spells, traits and reactions
                  so you can run them in a fight.
                </p>
              )}
            </div>
          ) : (
            <div className="rounded border border-dashed border-border p-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-muted">No stats</span>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    const fresh = blankStatBlock(system, { campaignId });
                    fresh.name = draft.name.trim() || 'NPC';
                    setDraft((d) => statNpc(d, fresh));
                    setBlockEditor(true);
                  }}
                >
                  Give them stats
                </button>
              </div>
              <p className="mt-1 text-[11px] text-muted">
                Roleplay only. Add stats to run them in combat — they keep their
                notes, portrait and relationships.
              </p>
            </div>
          )}
        </div>

        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            className="btn btn-ghost"
            onClick={onCancel}
          >
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() =>
              onSave({
                ...draft,
                name: draft.name.trim() || 'Unnamed',
                tags: tagsFromInput(tagText),
                writeBackHp:
                  draft.kind === 'statted' ? draft.writeBackHp !== false : false,
              })
            }
          >
            Save to roster
          </button>
        </div>
      </div>
      {blockEditor && block && (
        <LazyOverlay>
          <CreatureEditor
            system={block.system ?? system}
            campaignId={block.campaignId ?? campaignId}
            mode="edit"
            initial={block}
            embedded
            title={`${draft.name.trim() || 'NPC'} — stat block`}
            onClose={() => setBlockEditor(false)}
            onSaved={(next) =>
              setDraft((d) => ({
                ...d,
                statBlock: next,
                name: d.name.trim() || next.name,
                persistentHp: d.persistentHp ?? {
                  current: next.hpAvg,
                  max: next.hpAvg,
                },
              }))
            }
          />
        </LazyOverlay>
      )}
    </div>
  );
}

function IntakeModal({
  mode,
  system,
  campaignId,
  onClose,
  onReady,
}: {
  mode: Exclude<CreateMode, null>;
  system: 'dnd5e' | 'pf2e';
  campaignId: string;
  onClose: () => void;
  onReady: (
    npc: NpcRecord,
    review?: { unparsed: string[]; confidenceNotes: string[]; warnings: string[] },
  ) => void;
}) {
  const dialog = useDialog({ onClose });
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);

  if (mode === 'manual-character') {
    return (
      <NpcQuickEditor
        npc={blankCharacterNpc('')}
        system={system}
        campaignId={campaignId}
        onCancel={onClose}
        onSave={(npc) => onReady(npc)}
      />
    );
  }

  if (mode === 'manual-statted') {
    const block = blankStatBlock(system, { campaignId });
    block.name = '';
    return (
      <NpcQuickEditor
        npc={npcFromStatBlock(block)}
        system={system}
        campaignId={campaignId}
        onCancel={onClose}
        onSave={(npc) => onReady(npc)}
      />
    );
  }

  const title = mode === 'paste' ? 'Paste stat block' : 'Import JSON';
  const placeholder =
    mode === 'paste'
      ? 'Paste a 5e stat block…'
      : 'Paste NpcRecord, StatBlock, or Open5e JSON…';

  return (
    <div {...dialog} role="dialog" aria-modal="true" aria-label="New NPC" className="fixed inset-0 z-40 flex items-start justify-center overflow-auto bg-black/70 backdrop-blur-sm p-4">
      <div className="my-4 w-full max-w-lg card p-4 shadow-2xl">
        <h3 className="mb-2 text-sm font-semibold text-text">{title}</h3>
        <textarea
          className="min-h-[200px] w-full rounded border border-border bg-panel-2 px-2 py-1.5 font-mono text-xs text-text"
          placeholder={placeholder}
          value={text}
          onChange={(e) => setText(e.target.value)}
          autoFocus
        />
        {error && <p className="mt-2 text-xs text-damage">{error}</p>}
        <div className="mt-3 flex justify-end gap-2">
          <button
            type="button"
            className="btn btn-ghost"
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setError(null);
              if (mode === 'paste') {
                const { npc, unparsed, confidenceNotes } = npcFromPaste(text);
                onReady(npc, { unparsed, confidenceNotes, warnings: [] });
                return;
              }
              const result = importNpcJson(text);
              if (!result.ok) {
                setError(result.error);
                return;
              }
              onReady(result.npc, {
                unparsed: [],
                confidenceNotes: [],
                warnings: result.warnings,
              });
            }}
          >
            Review
          </button>
        </div>
      </div>
    </div>
  );
}

export function NpcPanel() {
  const campaign = useStore((s) =>
    s.campaigns.find((c) => c.id === s.activeCampaignId) ?? null,
  );
  const upsertNpc = useStore((s) => s.upsertNpc);
  const deleteNpc = useStore((s) => s.deleteNpc);
  const addNpcToCombat = useStore((s) => s.addNpcToCombat);

  const [query, setQuery] = useState('');
  const [createMode, setCreateMode] = useState<CreateMode>(null);
  const [editing, setEditing] = useState<{
    npc: NpcRecord;
    review?: { unparsed: string[]; confidenceNotes: string[]; warnings: string[] };
  } | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);

  const results = useMemo(
    () => (campaign ? searchNpcs(campaign.npcs, query) : []),
    [campaign, query],
  );

  if (!campaign) return null;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2.5">
      <div className="flex flex-wrap gap-1">
        <button
          type="button"
          className="btn btn-sm btn-accent"
          onClick={() => setCreateMode('manual-character')}
        >
          <UserPlus size={12} aria-hidden />
          Character
        </button>
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => setCreateMode('manual-statted')}
        >
          <Plus size={12} aria-hidden />
          Statted
        </button>
        <button
          type="button"
          className="btn btn-sm btn-ghost"
          onClick={() => setCreateMode('paste')}
        >
          <ClipboardPaste size={12} aria-hidden />
          Paste
        </button>
        <button
          type="button"
          className="btn btn-sm btn-ghost"
          onClick={() => setCreateMode('json')}
        >
          <FileJson size={12} aria-hidden />
          JSON
        </button>
      </div>

      <label className="relative block">
        <span className="sr-only">Search NPCs</span>
        <Search
          size={13}
          className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted"
          aria-hidden
        />
        <input
          className="field w-full pr-7 pl-8 text-xs"
          placeholder="Search NPCs, factions, locations…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {query && (
          <button
            type="button"
            className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded p-0.5 text-muted hover:text-text"
            aria-label="Clear search"
            onClick={() => setQuery('')}
          >
            <X size={12} aria-hidden />
          </button>
        )}
      </label>

      <ul className="min-h-0 flex-1 space-y-0.5 overflow-auto text-sm">
        {results.length === 0 ? (
          <li className="rounded border border-dashed border-border p-3 text-xs text-muted">
            {campaign.npcs.length === 0
              ? 'No NPCs yet — recurring allies, rivals, and named creatures live here.'
              : 'No matches.'}
          </li>
        ) : (
          results.map((npc) => {
            const wound = woundedLabel(npc);
            return (
              <li key={npc.id}>
                <div
                  className="group flex items-center gap-1 rounded-md border border-transparent px-2 py-1.5 transition-colors hover:border-border hover:bg-panel-2"
                  style={
                    {
                      '--identity': hueHex(npcHueId(npc.id || npc.name)),
                    } as CSSProperties
                  }
                >
                  <button
                    type="button"
                    className="min-w-0 flex-1 text-left"
                    onClick={() => setEditing({ npc })}
                  >
                    <div className="flex items-center gap-2">
                      <PortraitThumb
                        portraitId={
                          npc.portraitId ??
                          npc.statBlock?.portraitId ??
                          (!(npc.portraitDataUrl || npc.statBlock?.portraitDataUrl)
                            ? autoAssignPortraitId({
                                name: npc.name,
                                role: npc.role,
                                type: npc.statBlock?.type,
                                tags: npc.tags,
                                kind: npc.statBlock ? 'monster' : 'npc',
                              })
                            : undefined)
                        }
                        src={npc.portraitDataUrl ?? npc.statBlock?.portraitDataUrl}
                        alt=""
                        size="xs"
                      />
                      <span className="name-identity truncate text-[13px] font-medium">
                        {npc.name}
                      </span>
                    </div>
                    <div className="truncate text-[10px] text-muted">
                      {[
                        npc.kind === 'statted' ? 'Statted' : npc.role,
                        npc.faction,
                        npc.location,
                        wound,
                      ]
                        .filter(Boolean)
                        .join(' · ') ||
                        (npc.persistentHp
                          ? `${npc.persistentHp.current}/${npc.persistentHp.max} HP`
                          : npc.tags.slice(0, 3).join(', '))}
                    </div>
                  </button>
                  <button
                    type="button"
                    title="Add to combat"
                    aria-label={`Add ${npc.name} to combat`}
                    className="btn btn-sm btn-accent shrink-0"
                    onClick={() => addNpcToCombat(npc.id)}
                  >
                    <Swords size={11} aria-hidden />
                  </button>
                  <button
                    type="button"
                    title="Delete NPC"
                    aria-label={`Delete ${npc.name}`}
                    className="btn btn-sm btn-ghost shrink-0 text-muted opacity-0 transition-opacity hover:text-damage group-hover:opacity-100 focus:opacity-100"
                    onClick={() => setPendingDeleteId(npc.id)}
                  >
                    <Trash2 size={12} aria-hidden />
                  </button>
                </div>
              </li>
            );
          })
        )}
      </ul>

      {createMode && (
        <IntakeModal
          mode={createMode}
          system={campaign.system}
          campaignId={campaign.id}
          onClose={() => setCreateMode(null)}
          onReady={(npc, review) => {
            setCreateMode(null);
            setEditing({ npc, review });
          }}
        />
      )}

      {editing && (
        <NpcQuickEditor
          npc={editing.npc}
          system={campaign.system}
          campaignId={campaign.id}
          review={editing.review}
          onCancel={() => setEditing(null)}
          onSave={(npc) => {
            upsertNpc(npc);
            setEditing(null);
          }}
        />
      )}

      {pendingDeleteId && (
        <ConfirmDialog
          title="Delete NPC?"
          message={`Delete ${
            campaign.npcs.find((n) => n.id === pendingDeleteId)?.name ?? 'this NPC'
          }?`}
          confirmLabel="Delete"
          danger
          onCancel={() => setPendingDeleteId(null)}
          onConfirm={() => {
            deleteNpc(pendingDeleteId);
            setPendingDeleteId(null);
          }}
        />
      )}
    </div>
  );
}
