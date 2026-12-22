import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Copy,
  Image as ImageIcon,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import { lazyRetry } from '../lib/lazy-retry';
/** The panel renders this many rows; passing it down lets the search stop early. */
/** Wait this long after the last keystroke before searching. */
const SEARCH_DEBOUNCE_MS = 120;
const RESULT_LIMIT = 40;

const CreatureEditor = lazyRetry(() =>
  import('./statblock/CreatureEditor').then((m) => ({
    default: m.CreatureEditor,
  })),
);

const AddToCombatDialog = lazyRetry(() =>
  import('./combat/AddToCombatDialog').then((m) => ({
    default: m.AddToCombatDialog,
  })),
);
import {
  buildCombatantsFromStatBlock,
  ensureBundledSeeded,
  getBestiaryStats,
  searchCreatures,
  setCreaturePortrait,
  type CreatureSearchResult,
} from '../lib/bestiary';
import { npcFromStatBlock } from '../lib/npc';
import { getSystemAdapter } from '../systems';
import { useStore } from '../store';
import type { NpcRecord, StatBlock } from '../types';
import type { EditorMode } from './statblock/CreatureEditor';
import { LazyOverlay } from './ui/LazyOverlay';
import { StatBlockPreview } from './statblock/StatBlockPreview';
import { creatureCatalogLine } from '../lib/creature-format';
import { NpcQuickEditor } from './NpcPanel';
import { PortraitField, PortraitThumb } from './ui/Portrait';
import { autoAssignPortraitId } from '../lib/portrait-bank';
import { Modal } from './ui/Modal';
import { NumberField } from './ui/NumberField';

function formatSyncedAt(ts?: number): string {
  if (!ts) return 'never';
  return new Date(ts).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function BestiaryPanel() {
  const campaign = useStore((s) =>
    s.campaigns.find((c) => c.id === s.activeCampaignId) ?? null,
  );
  const settings = useStore((s) => s.settings);
  const addCombatant = useStore((s) => s.addCombatant);
  const upsertNpc = useStore((s) => s.upsertNpc);
  const pushLog = useStore((s) => s.pushLog);
  const pushToast = useStore((s) => s.pushToast);

  const [query, setQuery] = useState('');
  const [results, setResults] = useState<CreatureSearchResult[]>([]);
  const [quantity, setQuantity] = useState(1);
  const [busy, setBusy] = useState(false);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const [stats, setStats] = useState<Awaited<ReturnType<typeof getBestiaryStats>> | null>(
    null,
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editor, setEditor] = useState<{
    mode: EditorMode;
    initial?: StatBlock;
  } | null>(null);
  const [npcDraft, setNpcDraft] = useState<NpcRecord | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [portraitOpen, setPortraitOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [addDraft, setAddDraft] = useState<StatBlock | null>(null);
  const autoSyncRef = useRef(false);

  const adapter = campaign ? getSystemAdapter(campaign.system) : null;
  const campaignId = campaign?.id;
  const system = campaign?.system;
  const readyKey = campaignId && system ? `${campaignId}:${system}:${refreshKey}` : null;
  const bestiaryReady = readyKey !== null && loadedKey === readyKey;

  /*
   * Effects below read these through refs on purpose. The seed effect runs per
   * campaign, not per keystroke, but when it finishes it must search for what
   * the box says now, not what it said when seeding began.
   */
  const queryRef = useRef(query);
  /** The system on screen now, so a sync that outlives a campaign switch can tell. */
  const systemRef = useRef(system);

  useEffect(() => {
    queryRef.current = query;
    systemRef.current = system;
  }, [query, system]);

  const refreshStats = async () => {
    if (!campaign) return;
    setStats(await getBestiaryStats(campaign.system));
  };

  /**
   * Re-run the search after the catalog changed. Called at the end of a sync,
   * which can take minutes, so it reads the box as it is now, not as it was
   * when the sync started.
   */
  const refreshSearch = async () => {
    if (!campaign) return;
    const found = await searchCreatures({
      system: campaign.system,
      campaignId: campaign.id,
      query: queryRef.current,
      limit: RESULT_LIMIT,
    });
    setResults(found);
  };

  useEffect(() => {
    if (!campaignId || !system || !readyKey) return;
    let cancelled = false;
    (async () => {
      try {
        const searchNow = () =>
          searchCreatures({
            system,
            campaignId,
            query: queryRef.current,
            limit: RESULT_LIMIT,
          });
        // Do not wait on 5e SRD seeding before showing PF2e (or already-synced 5e).
        const seed = ensureBundledSeeded();
        const [nextStats, found] = await Promise.all([
          getBestiaryStats(system),
          searchNow(),
        ]);
        if (!cancelled) {
          setStats(nextStats);
          setResults(found);
          setSelectedId((id) => id ?? found[0]?.creature.id ?? null);
          setLoadedKey(readyKey);
        }
        await seed;
        if (cancelled || system !== 'dnd5e') return;
        const [seededStats, seededFound] = await Promise.all([
          getBestiaryStats(system),
          searchNow(),
        ]);
        if (!cancelled) {
          setStats(seededStats);
          setResults(seededFound);
        }
      } catch (err) {
        if (!cancelled) {
          setSyncMsg(err instanceof Error ? err.message : 'Could not open bestiary');
          setLoadedKey(readyKey);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [campaignId, system, readyKey]);

  useEffect(() => {
    if (!campaignId || !system || !bestiaryReady) return;
    let cancelled = false;
    const handle = window.setTimeout(async () => {
      const found = await searchCreatures({
        system,
        campaignId,
        query,
        limit: RESULT_LIMIT,
      });
      if (!cancelled) {
        setResults(found);
        if (found[0]) setSelectedId((id) => id ?? found[0]!.creature.id);
      }
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(handle);
    };
  }, [campaignId, system, query, bestiaryReady]);

  const visibleResults = useMemo(
    () => (campaignId && system ? results : []),
    [campaignId, system, results],
  );

  const selected = useMemo(
    () =>
      visibleResults.find((r) => r.creature.id === selectedId) ?? visibleResults[0],
    [visibleResults, selectedId],
  );

  useEffect(() => {
    autoSyncRef.current = false;
  }, [campaignId, system]);

  const runSync = async () => {
    if (!adapter?.bestiary.syncEnabled || !adapter.bestiary.sync) return;
    const syncedSystem = system;
    setBusy(true);
    setSyncMsg('Fetching catalog…');
    try {
      const result = await adapter.bestiary.sync((p) => {
        setSyncMsg(p.message ?? 'Syncing…');
      });
      pushLog(
        `Bestiary synced: ${result.count} creatures (${result.retired} retired)`,
        'system',
      );
      // The DM may have switched to a campaign in another system meanwhile;
      // its panel must not be handed this system's stats and results.
      if (systemRef.current !== syncedSystem) return;
      await refreshStats();
      await refreshSearch();
    } catch (err) {
      setSyncMsg(err instanceof Error ? err.message : 'Sync failed');
      pushLog(
        `Bestiary sync failed: ${err instanceof Error ? err.message : String(err)}`,
        'system',
      );
    } finally {
      setBusy(false);
    }
  };

  // The auto-sync effect calls the latest runSync without re-running on it.
  const runSyncRef = useRef(runSync);
  useEffect(() => {
    runSyncRef.current = runSync;
  });

  useEffect(() => {
    if (!bestiaryReady || !adapter?.bestiary.syncEnabled) return;
    if (stats?.lastSyncedAt || autoSyncRef.current) return;
    autoSyncRef.current = true;
    void runSyncRef.current();
  }, [bestiaryReady, adapter, stats?.lastSyncedAt]);

  if (!campaign || !adapter) {
    return <p className="text-muted">Select a campaign to search the bestiary.</p>;
  }

  const addCreature = (creature: StatBlock, count: number) => {
    const combatants = buildCombatantsFromStatBlock(creature, {
      quantity: count,
      hpMode: settings.hpRollMode,
    });
    for (const c of combatants) addCombatant(c);
    pushToast(
      `${creature.name}${combatants.length > 1 ? ` ×${combatants.length}` : ''} added to combat`,
    );
  };

  const addSelected = () => {
    if (!selected) return;
    addCreature(selected.creature, quantity);
  };

  const openAddDialog = (creature: StatBlock) => {
    setSheetOpen(false);
    setAddDraft(creature);
  };

  const toNpc = () => {
    if (!selected) return;
    setNpcDraft(npcFromStatBlock(selected.creature));
  };

  const catalogCount = (stats?.totalVisible ?? 0).toLocaleString();

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2.5">
      <div className="flex flex-wrap items-center gap-1 text-xs text-muted">
        <p className="min-w-0 flex-1 truncate">
          {adapter.bestiary.syncEnabled ? (
            <>
              <span className="font-mono-stats font-semibold tabular-nums text-text">
                {catalogCount}
              </span>
              {stats?.lastSyncedAt
                ? ` · ${formatSyncedAt(stats.lastSyncedAt)}`
                : busy
                  ? ' · fetching'
                  : campaign.system === 'pf2e'
                    ? ' · Monster Core'
                    : ' · SRD'}
              {stats && stats.retired > 0 ? ` · ${stats.retired} retired` : ''}
            </>
          ) : (
            'PF2e: homebrew & paste'
          )}
        </p>
        {adapter.bestiary.syncEnabled && (
          <button
            type="button"
            disabled={busy}
            className="btn btn-sm btn-ghost"
            title="Sync creature catalog"
            onClick={() => void runSync()}
          >
            <RefreshCw size={12} className={busy ? 'animate-spin' : undefined} aria-hidden />
            <span>{busy ? 'Syncing' : 'Sync'}</span>
          </button>
        )}
        <button
          type="button"
          className="btn btn-sm btn-ghost"
          onClick={() => setEditor({ mode: 'new' })}
        >
          <Plus size={12} aria-hidden />
          New
        </button>
        <button
          type="button"
          className="btn btn-sm btn-ghost"
          onClick={() => setEditor({ mode: 'import' })}
        >
          <Upload size={12} aria-hidden />
          Import
        </button>
      </div>
      {syncMsg && !busy && (
        <p className="text-[11px] text-muted">{syncMsg}</p>
      )}
      {!adapter.bestiary.syncEnabled && adapter.bestiary.syncDisabledReason && (
        <p className="text-[11px] leading-relaxed text-muted">
          {adapter.bestiary.syncDisabledReason}
        </p>
      )}

      <div className="flex items-center gap-1.5">
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">Search creatures</span>
          <Search
            size={13}
            className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted"
            aria-hidden
          />
          <input
            className="field w-full pr-7 pl-8 text-xs"
            placeholder="Search creatures…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && selected) {
                e.preventDefault();
                addSelected();
              }
            }}
            id="bestiary-search"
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
        <label className="flex shrink-0 items-center gap-1 text-[11px] text-muted" title="Quantity to add">
          <span>×</span>
          <NumberField
            min={1}
            max={12}
            className="field w-11 py-1 text-center font-mono-stats text-xs tabular-nums"
            value={quantity}
            onChange={(n) =>
              setQuantity(Math.min(12, Math.max(1, n || 1)))
            }
          />
        </label>
      </div>

      <ul className="min-h-0 flex-1 space-y-0.5 overflow-auto text-sm">
        {!bestiaryReady ? (
          <li className="text-muted">Loading creatures…</li>
        ) : visibleResults.length === 0 && busy ? (
          <li className="text-muted">{syncMsg ?? 'Fetching catalog…'}</li>
        ) : visibleResults.length === 0 ? (
          <li className="space-y-2 py-2 text-xs leading-relaxed text-muted">
            {!adapter.bestiary.syncEnabled ? (
              <p>
                No PF2e creatures yet. There is no bundled PF2e catalog — build one
                with <span className="text-text">New</span> or{' '}
                <span className="text-text">Import</span>.
              </p>
            ) : query.trim() ? (
              <p>
                No matches for “<span className="text-text">{query.trim()}</span>”.
                {!stats?.lastSyncedAt
                  ? campaign.system === 'pf2e'
                    ? ' Sync to load Monster Core, or add it as homebrew.'
                    : ' Only the bundled SRD creatures are available offline — sync for the full Open5e catalog.'
                  : ' Try a different name, or add it as homebrew.'}
              </p>
            ) : (
              <p>
                {campaign.system === 'pf2e'
                  ? 'No creatures available. Sync Monster Core from Archives of Nethys, or create your own.'
                  : 'No creatures available. Sync the Open5e catalog, or create your own.'}
              </p>
            )}
            <div className="flex flex-wrap gap-1">
              <button
                type="button"
                className="btn btn-sm btn-accent"
                onClick={() => setEditor({ mode: 'new' })}
              >
                New
              </button>
              {adapter.bestiary.syncEnabled && !stats?.lastSyncedAt && (
                <button
                  type="button"
                  disabled={busy}
                  className="btn btn-sm btn-ghost"
                  onClick={runSync}
                >
                  {busy ? 'Syncing…' : 'Sync'}
                </button>
              )}
            </div>
          </li>
        ) : (
          visibleResults.map((r) => (
            <li key={r.creature.id} className="flex items-center gap-1">
              <button
                type="button"
                className={`flex min-w-0 flex-1 items-center gap-2 rounded-md border px-2 py-1.5 text-left transition-colors ${
                  selected?.creature.id === r.creature.id
                    ? 'border-accent/45 bg-accent/10 text-text'
                    : 'border-transparent text-text hover:border-border hover:bg-panel-2'
                }`}
                onClick={() => {
                  setSelectedId(r.creature.id);
                  setSheetOpen(true);
                }}
                onDoubleClick={() => {
                  setSheetOpen(false);
                  if (r.creature.origin === 'homebrew') {
                    setEditor({ mode: 'edit', initial: r.creature });
                  } else {
                    setEditor({ mode: 'clone', initial: r.creature });
                  }
                }}
              >
                <PortraitThumb
                  portraitId={
                    r.creature.portraitId ??
                    (!r.creature.portraitDataUrl
                      ? autoAssignPortraitId({
                          name: r.creature.name,
                          type: r.creature.type,
                          kind: 'monster',
                        })
                      : undefined)
                  }
                  src={r.creature.portraitDataUrl}
                  alt=""
                  size="xs"
                />
                <span className="min-w-0 flex-1">
                  <span className="name-identity block truncate text-[13px] font-medium">
                    {r.creature.name}
                  </span>
                  <span className="block truncate text-[10px] text-muted">
                    {creatureCatalogLine(
                      r.creature,
                      adapter.statBlockForm.showPf2eBlock,
                    )}
                    {r.badge === 'Homebrew' || r.badge === 'This campaign'
                      ? ' · Homebrew'
                      : ''}
                  </span>
                </span>
              </button>
              <button
                type="button"
                className="btn btn-sm btn-accent shrink-0"
                aria-label={`Add ${quantity} ${r.creature.name} to combat`}
                title={`Add ${quantity} to combat`}
                onClick={() => addCreature(r.creature, quantity)}
              >
                <Plus size={12} aria-hidden />
                <span>Add</span>
              </button>
            </li>
          ))
        )}
      </ul>

      {selected && (
        <div className="space-y-2 border-t border-border pt-2.5">
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              className="min-w-0 flex-1 text-left"
              onClick={() => setSheetOpen(true)}
            >
              <p className="name-identity truncate text-xs font-semibold text-text">
                {selected.creature.name}
              </p>
              <p className="truncate text-[10px] text-muted">
                {creatureCatalogLine(
                  selected.creature,
                  adapter.statBlockForm.showPf2eBlock,
                )}
              </p>
            </button>
            <button
              type="button"
              className="btn btn-sm btn-accent"
              title="Roll or type hit points, saves and initiative bonus before adding"
              onClick={() => openAddDialog(selected.creature)}
            >
              <SlidersHorizontal size={11} aria-hidden />
              Custom
            </button>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              title="Copy to NPC roster"
              onClick={toNpc}
            >
              <UserPlus size={12} aria-hidden />
            </button>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              title="Clone as homebrew"
              disabled={!selected}
              onClick={() => {
                setSheetOpen(false);
                setEditor({ mode: 'clone', initial: selected.creature });
              }}
            >
              <Copy size={12} aria-hidden />
            </button>
            {selected.creature.origin === 'homebrew' && (
              <button
                type="button"
                className="btn btn-sm btn-on"
                title="Edit homebrew creature"
                onClick={() => {
                  setSheetOpen(false);
                  setEditor({ mode: 'edit', initial: selected.creature });
                }}
              >
                <Pencil size={12} aria-hidden />
              </button>
            )}
            <button
              type="button"
              className={`btn btn-sm ${portraitOpen ? 'btn-on' : 'btn-ghost'}`}
              title="Set portrait"
              onClick={() => setPortraitOpen((open) => !open)}
            >
              <ImageIcon size={12} aria-hidden />
            </button>
          </div>
          {portraitOpen && (
            <PortraitField
              size="sm"
              label={`Portrait · ${selected.creature.name}`}
              value={selected.creature.portraitDataUrl}
              portraitId={selected.creature.portraitId}
              autoHint={{
                name: selected.creature.name,
                type: selected.creature.type,
                kind: 'monster',
              }}
              onChange={(portraitId) => {
                void (async () => {
                  const saved = await setCreaturePortrait(
                    selected.creature.id,
                    portraitId,
                  );
                  if (!saved) return;
                  setRefreshKey((k) => k + 1);
                })();
              }}
            />
          )}
        </div>
      )}

      {sheetOpen && selected && (
        <Modal
          title={selected.creature.name}
          size="lg"
          onClose={() => setSheetOpen(false)}
          footer={
            <>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => {
                  setSheetOpen(false);
                  toNpc();
                }}
              >
                <UserPlus size={12} aria-hidden />
                To NPC
              </button>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => {
                  setSheetOpen(false);
                  setEditor({ mode: 'clone', initial: selected.creature });
                }}
              >
                <Copy size={12} aria-hidden />
                Clone
              </button>
              {selected.creature.origin === 'homebrew' && (
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => {
                    setSheetOpen(false);
                    setEditor({ mode: 'edit', initial: selected.creature });
                  }}
                >
                  <Pencil size={12} aria-hidden />
                  Edit
                </button>
              )}
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => openAddDialog(selected.creature)}
              >
                <SlidersHorizontal size={12} aria-hidden />
                Custom add…
              </button>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => addCreature(selected.creature, quantity)}
              >
                <Plus size={12} aria-hidden />
                Add to combat
              </button>
            </>
          }
        >
          <div className="max-h-[70vh] overflow-auto">
            <StatBlockPreview
              block={selected.creature}
              form={adapter.statBlockForm}
              hideTitle
            />
          </div>
        </Modal>
      )}

      {editor && (
        <LazyOverlay>
        <CreatureEditor
          system={campaign.system}
          campaignId={campaign.id}
          mode={editor.mode}
          initial={editor.initial}
          onClose={() => setEditor(null)}
          onSaved={(creature) => {
            pushLog(`Saved homebrew “${creature.name}”`, 'system');
            setSelectedId(creature.id);
            setRefreshKey((k) => k + 1);
            void refreshStats();
          }}
          onDeleted={(id) => {
            pushLog('Deleted homebrew creature', 'system');
            if (selectedId === id) setSelectedId(null);
            setRefreshKey((k) => k + 1);
            void refreshStats();
          }}
        />
        </LazyOverlay>
      )}

      {addDraft && (
        <LazyOverlay>
          <AddToCombatDialog
            creature={addDraft}
            system={campaign.system}
            defaultQuantity={quantity}
            onClose={() => setAddDraft(null)}
            onAdd={({ block, quantity: count, hpEntry, nameOverride }) => {
              const combatants = buildCombatantsFromStatBlock(block, {
                quantity: count,
                hpMode: settings.hpRollMode,
                hpEntry,
                nameOverride,
              });
              for (const c of combatants) addCombatant(c);
              const label = nameOverride || block.name;
              pushToast(
                `${label}${count > 1 ? ` ×${count}` : ''} added to combat`,
              );
              if (hpEntry.kind === 'rolled') {
                pushLog(
                  `${label} entered on rolled HP (${hpEntry.expr}): ${combatants
                    .map((c) => c.maxHp)
                    .join(', ')}`,
                  'system',
                );
              }
              setAddDraft(null);
            }}
          />
        </LazyOverlay>
      )}

      {npcDraft && (
        <NpcQuickEditor
          npc={npcDraft}
          system={campaign.system}
          campaignId={campaign.id}
          onCancel={() => setNpcDraft(null)}
          onSave={(npc) => {
            upsertNpc(npc);
            pushLog(`NPC “${npc.name}” added to roster`, 'system');
            setNpcDraft(null);
          }}
        />
      )}
    </div>
  );
}
