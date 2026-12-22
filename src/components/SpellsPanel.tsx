import { useEffect, useMemo, useRef, useState } from 'react';
import { Pencil, Plus, RefreshCw, Search, X } from 'lucide-react';
import { lazyRetry } from '../lib/lazy-retry';
const SpellEditor = lazyRetry(() =>
  import('./spells/SpellEditor').then((m) => ({ default: m.SpellEditor })),
);
import {
  blankSpell,
  ensureSpellsSeeded,
  getSpellStats,
  searchSpells,
  type SpellSearchResult,
} from '../lib/spells';
import { getSystemAdapter } from '../systems';
import { useStore } from '../store';
import type { Spell } from '../types';
import { LazyOverlay } from './ui/LazyOverlay';
import { SpellPreview } from './spells/SpellPreview';
import { spellLevelLabel } from '../lib/spells';
import { Modal } from './ui/Modal';

/** Wait this long after the last keystroke before searching. */
const SEARCH_DEBOUNCE_MS = 120;
/** Most spells listed at once; the search box narrows the rest. */
const RESULT_LIMIT = 60;
const DND5E_MAX_SPELL_LEVEL = 9;
const PF2E_MAX_SPELL_RANK = 10;

function formatSyncedAt(ts?: number): string {
  if (!ts) return 'never';
  return new Date(ts).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function SpellsPanel() {
  const campaign = useStore((s) =>
    s.campaigns.find((c) => c.id === s.activeCampaignId) ?? null,
  );
  const pushLog = useStore((s) => s.pushLog);

  const [query, setQuery] = useState('');
  const [level, setLevel] = useState<number | 'all'>('all');
  const [results, setResults] = useState<SpellSearchResult[]>([]);
  const [busy, setBusy] = useState(false);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const [stats, setStats] = useState<Awaited<ReturnType<typeof getSpellStats>> | null>(
    null,
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [editor, setEditor] = useState<Spell | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const autoSyncRef = useRef(false);

  const adapter = campaign ? getSystemAdapter(campaign.system) : null;
  const campaignId = campaign?.id;
  const system = campaign?.system;
  const maxLevel = system === 'pf2e' ? PF2E_MAX_SPELL_RANK : DND5E_MAX_SPELL_LEVEL;
  const readyKey = campaignId && system ? `${campaignId}:${system}:${refreshKey}` : null;
  const ready = readyKey !== null && loadedKey === readyKey;

  /*
   * The seed effect runs per campaign, not per keystroke; it reads the filters
   * through refs so its first search matches what the boxes say when it lands.
   */
  const queryRef = useRef(query);
  const levelRef = useRef(level);
  /** The system on screen now, so a sync that outlives a campaign switch can tell. */
  const systemRef = useRef(system);

  useEffect(() => {
    queryRef.current = query;
    levelRef.current = level;
    systemRef.current = system;
  }, [query, level, system]);

  const refreshStats = async () => {
    if (!campaign) return;
    setStats(await getSpellStats(campaign.system));
  };

  useEffect(() => {
    if (!campaignId || !system || !readyKey) return;
    let cancelled = false;
    (async () => {
      try {
        await ensureSpellsSeeded();
        if (cancelled) return;
        const [nextStats, found] = await Promise.all([
          getSpellStats(system),
          searchSpells({
            system,
            campaignId,
            query: queryRef.current,
            level: levelRef.current === 'all' ? undefined : levelRef.current,
          }),
        ]);
        if (!cancelled) {
          setStats(nextStats);
          setResults(found.slice(0, RESULT_LIMIT));
          setSelectedId((id) => id ?? found[0]?.spell.id ?? null);
          setLoadedKey(readyKey);
        }
      } catch (err) {
        if (!cancelled) {
          setSyncMsg(err instanceof Error ? err.message : 'Could not open spells');
          setLoadedKey(readyKey);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [campaignId, system, readyKey]);

  useEffect(() => {
    if (!campaignId || !system || !ready) return;
    let cancelled = false;
    const handle = window.setTimeout(async () => {
      const found = await searchSpells({
        system,
        campaignId,
        query,
        level: level === 'all' ? undefined : level,
      });
      if (!cancelled) {
        setResults(found.slice(0, RESULT_LIMIT));
        if (found[0]) setSelectedId((id) => id ?? found[0]!.spell.id);
      }
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(handle);
    };
  }, [campaignId, system, query, level, ready]);

  const visibleResults = useMemo(
    () => (campaignId && system ? results : []),
    [campaignId, system, results],
  );

  const selected = useMemo(
    () =>
      visibleResults.find((r) => r.spell.id === selectedId) ?? visibleResults[0],
    [visibleResults, selectedId],
  );

  const runSync = async () => {
    if (!adapter?.spells.syncEnabled || !adapter.spells.sync) return;
    const syncedSystem = system;
    setBusy(true);
    setSyncMsg('Fetching catalog…');
    try {
      const result = await adapter.spells.sync((p) => {
        setSyncMsg(p.message ?? 'Syncing…');
      });
      pushLog(
        `Spells synced: ${result.count} (${result.retired} retired)`,
        'system',
      );
      // A campaign switch mid-sync must not be handed this system's stats.
      if (systemRef.current !== syncedSystem) return;
      await refreshStats();
      setRefreshKey((k) => k + 1);
    } catch (err) {
      setSyncMsg(err instanceof Error ? err.message : 'Sync failed');
      pushLog(
        `Spell sync failed: ${err instanceof Error ? err.message : String(err)}`,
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
    if (!ready || !adapter?.spells.syncEnabled) return;
    if (stats?.lastSyncedAt || autoSyncRef.current) return;
    autoSyncRef.current = true;
    void runSyncRef.current();
  }, [ready, adapter, stats?.lastSyncedAt]);

  if (!campaign || !adapter) {
    return <p className="text-muted">Select a campaign to search spells.</p>;
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2.5">
      <div className="flex flex-wrap items-center gap-1 text-xs text-muted">
        <p className="min-w-0 flex-1 truncate">
          {adapter.spells.syncEnabled ? (
            <>
              <span className="font-mono-stats font-semibold tabular-nums text-text">
                {(stats?.totalVisible ?? 0).toLocaleString()}
              </span>
              {stats?.lastSyncedAt
                ? ` · ${formatSyncedAt(stats.lastSyncedAt)}`
                : busy
                  ? ' · fetching'
                  : ' · bundled'}
            </>
          ) : (
            (adapter.spells.syncDisabledReason ?? 'Player Core subset + homebrew')
          )}
        </p>
        {adapter.spells.syncEnabled && (
          <button
            type="button"
            disabled={busy}
            className="btn btn-sm btn-ghost"
            onClick={() => void runSync()}
          >
            <RefreshCw size={12} className={busy ? 'animate-spin' : undefined} aria-hidden />
            <span>{busy ? 'Syncing' : 'Sync'}</span>
          </button>
        )}
        <button
          type="button"
          className="btn btn-sm btn-accent"
          onClick={() =>
            setEditor(blankSpell(campaign.system, { campaignId: campaign.id }))
          }
        >
          <Plus size={12} aria-hidden />
          New
        </button>
      </div>
      {syncMsg && !busy && (
        <p className="text-[11px] text-muted">{syncMsg}</p>
      )}

      <div className="flex items-center gap-1.5">
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">Search spells</span>
          <Search
            size={13}
            className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted"
            aria-hidden
          />
          <input
            id="spell-search"
            className="field w-full pr-7 pl-8 text-xs"
            placeholder="Search spells…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && selected) {
                e.preventDefault();
                setPreviewOpen(true);
              }
            }}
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
        <label className="sr-only" htmlFor="spell-level">
          Level
        </label>
        <select
          id="spell-level"
          className="field w-[5.75rem] shrink-0 py-1 text-xs"
          value={level === 'all' ? 'all' : String(level)}
          onChange={(e) => {
            const v = e.target.value;
            setLevel(v === 'all' ? 'all' : Number(v));
          }}
        >
          <option value="all">All</option>
          <option value="0">Cantrip</option>
          {Array.from({ length: maxLevel }, (_, i) => i + 1).map((n) => (
            <option key={n} value={String(n)}>
              Lvl {n}
            </option>
          ))}
        </select>
      </div>

      <ul className="min-h-0 flex-1 space-y-0.5 overflow-auto text-sm">
        {!ready ? (
          <li className="p-2 text-xs text-muted">Loading spells…</li>
        ) : visibleResults.length === 0 ? (
          <li className="rounded border border-dashed border-border p-3 text-xs text-muted">
            No spells match. Try another name, or add homebrew.
          </li>
        ) : (
          visibleResults.map((r) => (
            <li key={r.spell.id}>
              <button
                type="button"
                className={`flex w-full items-center gap-2 rounded-md border px-2 py-1.5 text-left transition-colors ${
                  selected?.spell.id === r.spell.id
                    ? 'border-accent/45 bg-accent/10 text-text'
                    : 'border-transparent text-text hover:border-border hover:bg-panel-2'
                }`}
                onClick={() => {
                  setSelectedId(r.spell.id);
                  setPreviewOpen(true);
                }}
                onDoubleClick={() => {
                  if (r.spell.origin === 'homebrew') setEditor(r.spell);
                }}
              >
                <span className="min-w-0 flex-1">
                  <span className="name-identity block truncate text-[13px] font-medium">
                    {r.spell.name}
                  </span>
                  <span className="block truncate text-[10px] capitalize text-muted">
                    {spellLevelLabel(r.spell)}
                    {r.spell.school ? ` · ${r.spell.school}` : ''}
                    {r.badge === 'Homebrew' || r.badge === 'This campaign'
                      ? ` · ${r.badge}`
                      : ''}
                  </span>
                </span>
                {r.spell.concentration && (
                  <span
                    className="shrink-0 font-mono-stats text-[10px] font-semibold text-condition"
                    title="Concentration"
                  >
                    C
                  </span>
                )}
              </button>
            </li>
          ))
        )}
      </ul>

      {previewOpen && selected && (
        <Modal
          title={selected.spell.name}
          size="lg"
          onClose={() => setPreviewOpen(false)}
          footer={
            selected.spell.origin === 'homebrew' ? (
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => {
                  setPreviewOpen(false);
                  setEditor(selected.spell);
                }}
              >
                <Pencil size={12} aria-hidden />
                Edit
              </button>
            ) : undefined
          }
        >
          <SpellPreview spell={selected.spell} hideTitle />
        </Modal>
      )}

      {editor && (
        <LazyOverlay>
        <SpellEditor
          system={campaign.system}
          campaignId={campaign.id}
          initial={editor}
          onClose={() => setEditor(null)}
          onSaved={() => {
            setRefreshKey((k) => k + 1);
            void refreshStats();
          }}
          onDeleted={() => {
            setSelectedId(null);
            setRefreshKey((k) => k + 1);
            void refreshStats();
          }}
        />
        </LazyOverlay>
      )}
    </div>
  );
}
