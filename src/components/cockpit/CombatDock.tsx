import { useEffect, useState } from 'react';
import {
  buildCombatantsFromStatBlock,
  ensureBundledSeeded,
  searchCreatures,
  type CreatureSearchResult,
} from '../../lib/bestiary';
import { useInspect } from '../../lib/inspect';
import { lazyRetry } from '../../lib/lazy-retry';
import { activeParty } from '../../lib/party';
import { selectActiveCampaign, selectActiveCombat, useStore } from '../../store';
import type { StatBlock } from '../../types';
import { LazyOverlay } from '../ui/LazyOverlay';

const EncounterLibrary = lazyRetry(() =>
  import('../EncounterLibrary').then((m) => ({ default: m.EncounterLibrary })),
);

const QUICK_LIMIT = 8;

/** Mid-fight essentials: the party at a glance, and a fast way to add a creature. */
export function CombatDock({
  onOpenParty,
  onImport,
  onOpenBestiary,
}: {
  onOpenParty: () => void;
  onImport: () => void;
  onOpenBestiary: () => void;
}) {
  const campaign = useStore(selectActiveCampaign);
  const combatants = useStore((s) => selectActiveCombat(s).combatants);
  const hpMode = useStore((s) => s.settings.hpRollMode);
  const addCombatant = useStore((s) => s.addCombatant);
  const pushToast = useStore((s) => s.pushToast);
  const requestInspect = useInspect((s) => s.requestInspect);

  const [query, setQuery] = useState('');
  const [results, setResults] = useState<CreatureSearchResult[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);

  const campaignId = campaign?.id;
  const system = campaign?.system;

  useEffect(() => {
    if (!campaignId || !system) return;
    let cancelled = false;
    const t = window.setTimeout(async () => {
      try {
        await ensureBundledSeeded();
        const found = await searchCreatures({
          system,
          campaignId,
          query,
          limit: QUICK_LIMIT,
        });
        if (cancelled) return;
        setResults(found);
        setFailed(false);
      } catch {
        if (!cancelled) setFailed(true);
      }
    }, 120);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [campaignId, system, query]);

  if (!campaign) return null;

  const add = (creature: StatBlock) => {
    for (const c of buildCombatantsFromStatBlock(creature, { quantity: 1, hpMode })) {
      addCombatant(c);
    }
    pushToast(`${creature.name} added to combat`);
  };

  const party = activeParty(campaign.party);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <section>
        <h2 className="section-title mb-1.5">Party summary</h2>
        {party.length === 0 ? (
          <p className="text-xs text-muted">
            No characters at the table yet.{' '}
            <button type="button" className="text-accent underline" onClick={onOpenParty}>
              Add one
            </button>
          </p>
        ) : (
          <ul className="space-y-1.5">
            {party.map((p) => {
              const live = combatants.find((c) => c.sourcePartyMemberId === p.id);
              const hp = live?.hp ?? p.currentHp;
              const temp = live?.tempHp ?? p.tempHp;
              return (
                <li key={p.id}>
                  <button
                    type="button"
                    className="ck-mini-card"
                    title={live ? `Inspect ${p.name}` : `${p.name} is not on the tracker. Open Party`}
                    onClick={() => (live ? requestInspect(live.id) : onOpenParty())}
                  >
                    <span className="min-w-0">
                      <span className="name-identity block truncate text-sm">{p.name}</span>
                      <span className="block truncate text-[11px] text-muted">
                        {p.class || 'Adventurer'} {p.level} · PP {p.passivePerception}
                      </span>
                    </span>
                    <span className="shrink-0 text-right font-mono-stats text-xs tabular-nums">
                      <span className={`block ${hp <= 0 ? 'text-damage' : 'text-text'}`}>
                        HP {hp}/{live?.maxHp ?? p.maxHp}
                        {temp > 0 && <span className="text-heal"> +{temp}</span>}
                      </span>
                      <span className="block text-accent">AC {live?.ac ?? p.ac}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="flex min-h-40 flex-1 flex-col">
        <div className="mb-1.5 flex items-center justify-between">
          <h2 className="section-title">Quick add creatures</h2>
          <button type="button" className="text-[11px] text-accent" onClick={onOpenBestiary}>
            Full bestiary
          </button>
        </div>
        <input
          type="search"
          className="field mb-2 w-full text-sm"
          placeholder="Filter bestiary…"
          aria-label="Filter bestiary"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <ul className="min-h-0 flex-1 space-y-1.5 overflow-auto">
          {failed ? (
            <li className="text-xs text-damage">Could not open the bestiary.</li>
          ) : results == null ? (
            <li className="text-xs text-muted">Loading creatures…</li>
          ) : results.length === 0 ? (
            <li className="text-xs text-muted">No matches. Try the full bestiary.</li>
          ) : (
            results.map(({ creature }) => (
              <li key={creature.id} className="ck-mini-card">
                <span className="min-w-0">
                  <span className="name-identity block truncate text-sm">{creature.name}</span>
                  <span className="block font-mono-stats text-[11px] text-muted">
                    {creature.system === 'pf2e'
                      ? `Lvl ${creature.pf2e?.level ?? creature.cr}`
                      : `CR ${creature.cr}`}{' '}
                    · HP {creature.hpAvg} · AC {creature.ac}
                  </span>
                </span>
                <button
                  type="button"
                  className="btn btn-sm btn-accent shrink-0"
                  aria-label={`Add ${creature.name} to combat`}
                  onClick={() => add(creature)}
                >
                  + Add
                </button>
              </li>
            ))
          )}
        </ul>
      </section>

      <div className="grid grid-cols-2 gap-1.5">
        <button type="button" className="btn" onClick={onImport}>
          {campaign.system === 'pf2e' ? 'Import Pathbuilder' : 'Import DDB'}
        </button>
        <button type="button" className="btn" onClick={() => setLibraryOpen(true)}>
          Encounters
        </button>
      </div>

      {libraryOpen && (
        <LazyOverlay>
          <EncounterLibrary onClose={() => setLibraryOpen(false)} />
        </LazyOverlay>
      )}
    </div>
  );
}
