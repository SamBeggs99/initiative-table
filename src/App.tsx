import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { lazyRetry } from './lib/lazy-retry';
import { LazyOverlay } from './components/ui/LazyOverlay';
import { BestiaryPanel } from './components/BestiaryPanel';
import { SpellsPanel } from './components/SpellsPanel';
import { NpcPanel } from './components/NpcPanel';
import { VendorPanel } from './components/VendorPanel';
import { PartyPanel } from './components/PartyPanel';
import { InitiativeTracker } from './components/combat/InitiativeTracker';
import { CommandPalette } from './components/CommandPalette';
import { NotesPanel } from './components/NotesPanel';
import { TrackersPanel } from './components/TrackersPanel';
import { ScratchpadPanel } from './components/ScratchpadPanel';
import { CockpitFooter } from './components/cockpit/CockpitFooter';
import { CombatDock } from './components/cockpit/CombatDock';
import { TurnConsole } from './components/cockpit/TurnConsole';
import { ToastHost } from './components/ToastHost';
import { promoteLogToSessionNotes } from './lib/session-notes';
import {
  BloomCluster,
  Sprig,
  SproutMark,
} from './components/ornament/Botanical';

import { UndoBar } from './components/UndoBar';
import { CloudSyncGate } from './components/CloudSyncGate';
import { CloudStatusPill } from './components/CloudStatusPill';
import { StorageBanner } from './components/StorageBanner';
import { LocalOnlyBanner } from './components/LocalOnlyBanner';
import {
  INSPECTOR_QUERY,
  NARROW_QUERY,
  useMediaQuery,
} from './lib/use-media-query';
import {
  SIDE_PANEL_DEFAULT,
  SIDE_PANEL_MAX,
  SIDE_PANEL_MIN,
  clampSidePanelWidth,
  shouldSnapClosed,
  useSidePanelPrefs,
  type SidePanelPrefs,
} from './lib/side-panel';
import { useCloudAuth } from './lib/cloud/auth-context';
import { BootScreen, LoginScreen } from './components/LoginScreen';
import {
  selectActiveCampaign,
  selectActiveCombat,
  useStore,
} from './store';

// Split out of the entry chunk: none of these are on screen at boot.
const CampaignManager = lazyRetry(() =>
  import('./components/CampaignManager').then((m) => ({
    default: m.CampaignManager,
  })),
);
const CampaignSettings = lazyRetry(() =>
  import('./components/CampaignSettings').then((m) => ({
    default: m.CampaignSettings,
  })),
);
const FirstCampaignWizard = lazyRetry(() =>
  import('./components/FirstCampaignWizard').then((m) => ({
    default: m.FirstCampaignWizard,
  })),
);
const DevGallery = lazyRetry(() =>
  import('./components/DevGallery').then((m) => ({ default: m.DevGallery })),
);
const SignOutDialog = lazyRetry(() =>
  import('./components/SignOutDialog').then((m) => ({ default: m.SignOutDialog })),
);

type SessionMode = 'setup' | 'combat' | 'downtime';
type DockTab =
  | 'combat'
  | 'party'
  | 'npcs'
  | 'shops'
  | 'bestiary'
  | 'spells'
  | 'notes'
  | 'trackers';

/**
 * `name` is what a screen reader hears for the open region; the visible tab is
 * the only label a sighted DM needs. `desktopOnly` tabs have a pane of their
 * own on a phone (Combat, Log), so the roster there leaves them out.
 */
const DOCK_TABS: {
  id: DockTab;
  icon: string;
  label: string;
  name: string;
  desktopOnly?: boolean;
}[] = [
  { id: 'combat', icon: '⚔️', label: 'Combat', name: 'Combat summary', desktopOnly: true },
  { id: 'party', icon: '🛡️', label: 'Party', name: 'Players & characters' },
  { id: 'npcs', icon: '🎭', label: 'NPCs', name: 'NPC roster' },
  { id: 'shops', icon: '🪙', label: 'Shops', name: 'Shops & merchants' },
  { id: 'bestiary', icon: '📖', label: 'Bestiary', name: 'Bestiary' },
  { id: 'spells', icon: '✨', label: 'Spells', name: 'Spells' },
  { id: 'notes', icon: '📜', label: 'Notes', name: 'Session notes' },
  {
    id: 'trackers',
    icon: '⏳',
    label: 'Trackers',
    name: 'Trackers, scratchpad and log',
    desktopOnly: true,
  },
];

/** Below `md` the app shows one of these at a time, chosen from a bottom bar. */
type MobilePane = 'roster' | 'combat' | 'log';

function deriveSessionMode(
  started: boolean,
  combatantCount: number,
  partyCount: number,
  hasEnemy: boolean,
): SessionMode {
  if (started) return 'combat';
  if (partyCount > 0 && (combatantCount === 0 || !hasEnemy)) return 'downtime';
  return 'setup';
}

function CampaignStrip({
  onNewCampaign,
  onOpenPalette,
  onOpenNotes,
}: {
  onNewCampaign: () => void;
  onOpenPalette: () => void;
  /** Present on the desktop, where the strip is the full command bar. */
  onOpenNotes?: () => void;
}) {
  const campaigns = useStore((s) => s.campaigns);
  const activeCampaignId = useStore((s) => s.activeCampaignId);
  const setActiveCampaign = useStore((s) => s.setActiveCampaign);
  const active = campaigns.find((c) => c.id === activeCampaignId);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [managerOpen, setManagerOpen] = useState(false);
  // The open campaign stays listed even if archived, so the select can show it.
  const listed = campaigns.filter((c) => !c.archived || c.id === activeCampaignId);
  const archivedCount = campaigns.filter((c) => c.archived).length;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSettingsOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const campaignSelect = (className: string) => (
    <select
      className={className}
      value={activeCampaignId ?? ''}
      onChange={(e) => {
        if (e.target.value === '__new__') {
          onNewCampaign();
          return;
        }
        if (e.target.value === '__manage__') {
          setManagerOpen(true);
          return;
        }
        setActiveCampaign(e.target.value || null);
      }}
    >
      <option value="">Dungeon Master MultiTool</option>
      {listed.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name}
        </option>
      ))}
      <option value="__new__">+ New campaign…</option>
      <option value="__manage__">
        Manage campaigns…{archivedCount > 0 ? ` (${archivedCount} archived)` : ''}
      </option>
    </select>
  );

  const menu = (
    <HeaderOverflow
      hasCampaign={Boolean(active)}
      onNewCampaign={onNewCampaign}
      onOpenSettings={() => setSettingsOpen(true)}
      onManageCampaigns={() => setManagerOpen(true)}
    />
  );

  return (
    <>
      {onOpenNotes ? (
        <header className="ck-topbar">
          <div className="ck-brand">
            <span className="ck-crest" aria-hidden>
              20
            </span>
            <div className="min-w-0 flex-1">
              <label className="block min-w-0">
                <span className="sr-only">Campaign</span>
                {campaignSelect('ck-campaign')}
              </label>
              {active && (
                <span className="ck-breadcrumb">
                  {active.system === 'pf2e' ? 'Pathfinder 2e' : 'D&D 5e'} · Session{' '}
                  {active.sessionNumber ?? 1}
                </span>
              )}
            </div>
          </div>
          <TurnConsole />
          <div className="ck-utilities">
            <button
              type="button"
              className="ck-search shared-hide"
              title="Command palette"
              onClick={onOpenPalette}
            >
              <span className="truncate">Search or run a command…</span>
              <kbd className="font-mono-stats text-[10px]">Ctrl+K</kbd>
            </button>
            <div className="ck-utility-pills">
              <CloudStatusPill />
              {active && (
                <>
                  <button
                    type="button"
                    className="btn btn-sm shared-hide ck-wide-only"
                    onClick={onOpenNotes}
                  >
                    Session notes
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm shared-hide ck-wide-only"
                    onClick={() => setSettingsOpen(true)}
                  >
                    Settings
                  </button>
                </>
              )}
              {menu}
            </div>
          </div>
        </header>
      ) : (
      <header className="rail header-vine flex min-h-12 shrink-0 items-center gap-2 border-b border-border px-3 py-1.5 sm:px-4">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <SproutMark />
          <label className="flex min-w-0 flex-1 items-center">
            <span className="sr-only">Campaign</span>
            {campaignSelect(
              'max-w-full min-w-0 truncate border-0 bg-transparent py-1 font-display text-base font-semibold text-text outline-none focus:text-accent',
            )}
          </label>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <CloudStatusPill />
          <button
            type="button"
            className="btn btn-text btn-sm hidden sm:inline-flex shared-hide"
            title="Command palette"
            onClick={onOpenPalette}
          >
            <kbd className="chip font-mono-stats text-[10px]">Ctrl+K</kbd>
          </button>
          {menu}
        </div>
      </header>
      )}
      {managerOpen && (
        <LazyOverlay>
          <CampaignManager onClose={() => setManagerOpen(false)} />
        </LazyOverlay>
      )}
      {settingsOpen && (
        <LazyOverlay>
          <CampaignSettings onClose={() => setSettingsOpen(false)} />
        </LazyOverlay>
      )}
    </>
  );
}

function HeaderOverflow({
  hasCampaign,
  onNewCampaign,
  onOpenSettings,
  onManageCampaigns,
}: {
  hasCampaign: boolean;
  onNewCampaign: () => void;
  onOpenSettings: () => void;
  onManageCampaigns: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [signOutOpen, setSignOutOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const settings = useStore((s) => s.settings);
  const updateSettings = useStore((s) => s.updateSettings);
  const { configured, session, email } = useCloudAuth();

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: globalThis.MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label="Campaign and account menu"
        title="Campaign and account menu"
        onClick={() => setOpen((v) => !v)}
      >
        ⋯
      </button>
      {open && (
        <div
          role="menu"
          className="card absolute right-0 z-40 mt-1 min-w-44 overflow-hidden py-1 shadow-2xl"
        >
          <button
            type="button"
            role="menuitem"
            className="btn btn-ghost w-full justify-start rounded-none"
            onClick={() => {
              setOpen(false);
              onNewCampaign();
            }}
          >
            New campaign
          </button>
          <button
            type="button"
            role="menuitem"
            className="btn btn-ghost w-full justify-start rounded-none"
            onClick={() => {
              setOpen(false);
              onManageCampaigns();
            }}
          >
            Manage campaigns
          </button>
          {hasCampaign && (
            <button
              type="button"
              role="menuitem"
              className="btn btn-ghost w-full justify-start rounded-none"
              onClick={() => {
                setOpen(false);
                onOpenSettings();
              }}
            >
              Settings
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            className="btn btn-ghost w-full justify-start rounded-none"
            onClick={() =>
              updateSettings({
                theme: settings.theme === 'night' ? 'day' : 'night',
              })
            }
          >
            {settings.theme === 'night' ? 'Day theme' : 'Night theme'}
          </button>
          {hasCampaign && (
            <button
              type="button"
              role="menuitem"
              className="btn btn-ghost w-full justify-start rounded-none"
              onClick={() =>
                updateSettings({
                  density:
                    settings.density === 'compact' ? 'comfortable' : 'compact',
                })
              }
            >
              {settings.density === 'compact' ? 'Comfortable density' : 'Compact density'}
            </button>
          )}
          {configured && session && (
            <button
              type="button"
              role="menuitem"
              className="btn btn-ghost w-full justify-start rounded-none"
              title={email ? `Signed in as ${email}` : 'Sign out'}
              onClick={() => {
                setOpen(false);
                setSignOutOpen(true);
              }}
            >
              Sign out
            </button>
          )}
        </div>
      )}
      {signOutOpen && (
        <LazyOverlay>
          <SignOutDialog onClose={() => setSignOutOpen(false)} />
        </LazyOverlay>
      )}
    </div>
  );
}

function DmDock({
  tab,
  setTab,
  collapsed = false,
  onExpand,
  onCollapse,
  onStartWizard,
  importing = false,
  onImport,
  width,
  onResize,
  prefs,
  onPrefs,
}: {
  tab: DockTab;
  setTab: (t: DockTab) => void;
  collapsed?: boolean;
  onExpand?: () => void;
  onCollapse?: () => void;
  onStartWizard: () => void;
  /** Open the Party tab straight into its character import. */
  importing?: boolean;
  onImport?: () => void;
  /** Desktop only: drag the dock's right edge to resize it. */
  width?: number;
  onResize?: (width: number) => void;
  prefs?: SidePanelPrefs;
  onPrefs?: (patch: Partial<SidePanelPrefs>) => void;
}) {
  const active = useStore(selectActiveCampaign);
  const desktop = prefs != null;
  const tabs = DOCK_TABS.filter((t) => desktop || !t.desktopOnly);
  // A phone has no Combat or Trackers tab, so rotating onto one falls back.
  const shown = tabs.some((t) => t.id === tab) ? tab : 'party';

  if (collapsed) {
    return (
      <aside className="ck-pane ck-rail" aria-label="DM dock">
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          title="Show the dock"
          aria-label="Show the dock"
          onClick={onExpand}
        >
          »
        </button>
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            className={`btn btn-sm ${shown === t.id ? 'btn-on' : 'btn-ghost'}`}
            title={t.label}
            aria-label={t.label}
            onClick={() => {
              setTab(t.id);
              onExpand?.();
            }}
          >
            <span aria-hidden>{t.icon}</span>
          </button>
        ))}
      </aside>
    );
  }

  const counts: Partial<Record<DockTab, number>> = active
    ? {
        party: active.party.length,
        npcs: active.npcs.length,
        shops: (active.vendors ?? []).length,
        notes: (active.sessionNotes ?? []).length,
      }
    : {};

  return (
    <aside
      className={
        desktop
          ? 'ck-pane'
          : 'rail relative flex min-h-0 flex-1 flex-col'
      }
      aria-label="DM dock"
    >
      {width != null && onResize && onCollapse && (
        <PanelResizeHandle
          edge="right"
          label="Resize the DM dock"
          width={width}
          defaultWidth={SIDE_PANEL_DEFAULT.leftWidth}
          onResize={onResize}
          onSnapClosed={onCollapse}
        />
      )}
      {active && (
        <div className="ck-tabs" role="tablist" aria-label="Dock sections">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={shown === t.id}
              className="ck-tab"
              onClick={() => setTab(t.id)}
            >
              <span className="ck-tab-icon" aria-hidden>
                {t.icon}
              </span>
              <span>
                {t.label}
                {/* Zero is the least informative thing a badge can say. */}
                {counts[t.id] ? (
                  <span className="ml-0.5 font-mono-stats tabular-nums opacity-70">
                    {counts[t.id]}
                  </span>
                ) : null}
              </span>
            </button>
          ))}
        </div>
      )}
      <div
        className={`relative flex min-h-0 flex-1 flex-col overflow-auto text-sm ${
          active && shown === 'trackers' ? '' : 'p-3'
        }`}
      >
        {!active ? (
          <div className="flex flex-col items-center px-2 py-8 text-center">
            <BloomCluster />
            <p className="mt-3 text-muted">
              Create or select a campaign to manage players, NPCs, creatures, and
              notes.
            </p>
            <button
              type="button"
              className="btn btn-accent mt-3"
              onClick={onStartWizard}
            >
              Get started
            </button>
          </div>
        ) : (
          <section
            className="flex min-h-0 flex-1 flex-col"
            aria-label={DOCK_TABS.find((t) => t.id === shown)?.name}
          >
            {shown === 'combat' && (
              <CombatDock
                onOpenParty={() => setTab('party')}
                onOpenBestiary={() => setTab('bestiary')}
                onImport={() => onImport?.()}
              />
            )}
            {shown === 'party' && <PartyPanel startImport={importing} />}
            {shown === 'npcs' && <NpcPanel />}
            {shown === 'shops' && <VendorPanel />}
            {shown === 'bestiary' && <BestiaryPanel />}
            {shown === 'spells' && <SpellsPanel />}
            {shown === 'notes' && <NotesPanel />}
            {shown === 'trackers' && <TrackersAndLog prefs={prefs} onPrefs={onPrefs} />}
          </section>
        )}
      </div>
      {onCollapse && (
        <button
          type="button"
          className="btn btn-ghost btn-sm shrink-0 self-end"
          title="Hide the dock"
          onClick={onCollapse}
        >
          « Hide
        </button>
      )}
    </aside>
  );
}

/**
 * Grip on a side panel's inner edge: drag to resize (dragging well past the
 * minimum folds the panel away), arrow keys for the same from the keyboard,
 * double-click to put it back to its default width.
 */
function PanelResizeHandle({
  edge,
  label,
  width,
  defaultWidth,
  onResize,
  onSnapClosed,
}: {
  /** Which edge of its panel the grip sits on: the side facing the tracker. */
  edge: 'left' | 'right';
  label: string;
  width: number;
  /** What a double-click puts it back to. */
  defaultWidth: number;
  onResize: (width: number) => void;
  onSnapClosed: () => void;
}) {
  const drag = useRef<{
    x: number;
    width: number;
    live: number;
    grid: HTMLElement | null;
  } | null>(null);
  // A grip on the panel's left edge widens it when dragged left, and vice versa.
  const sign = edge === 'left' ? -1 : 1;
  // The grid column this grip drives: the stat block sits right, the dock left.
  const cssVar = edge === 'left' ? '--right-w' : '--left-w';
  const grow = edge === 'left' ? 'ArrowLeft' : 'ArrowRight';
  const shrink = edge === 'left' ? 'ArrowRight' : 'ArrowLeft';
  /*
   * While dragging, the width goes straight onto the grid's CSS variable:
   * committing it to React state on every pointer move re-rendered the whole
   * table and rewrote localStorage dozens of times a second. State (and the
   * saved preference) only hear about it once, when the drag ends.
   */
  const end = (el: HTMLElement, pointerId?: number, commit = true) => {
    const d = drag.current;
    drag.current = null;
    if (pointerId != null && el.hasPointerCapture(pointerId)) {
      el.releasePointerCapture(pointerId);
    }
    document.documentElement.classList.remove('is-resizing-panel');
    if (d && commit && d.live !== d.width) onResize(d.live);
  };
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={width}
      aria-valuemin={SIDE_PANEL_MIN}
      aria-valuemax={SIDE_PANEL_MAX}
      tabIndex={0}
      title="Drag to resize · drag past the edge to hide · double-click to reset"
      className={`panel-resize-handle panel-resize-handle-${edge}`}
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = {
          x: e.clientX,
          width,
          live: width,
          grid: e.currentTarget.closest<HTMLElement>('[data-panel-grid]'),
        };
        document.documentElement.classList.add('is-resizing-panel');
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        const raw = d.width + sign * (e.clientX - d.x);
        if (shouldSnapClosed(raw)) {
          end(e.currentTarget, e.pointerId, false);
          // Put back the width React last rendered, so reopening restores it.
          d.grid?.style.setProperty(cssVar, `${d.width}px`);
          onSnapClosed();
          return;
        }
        d.live = clampSidePanelWidth(raw);
        d.grid?.style.setProperty(cssVar, `${d.live}px`);
      }}
      onPointerUp={(e) => end(e.currentTarget, e.pointerId)}
      onPointerCancel={(e) => end(e.currentTarget, e.pointerId)}
      onDoubleClick={() => onResize(defaultWidth)}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 48 : 16;
        if (e.key === grow) {
          e.preventDefault();
          onResize(width + step);
        } else if (e.key === shrink) {
          e.preventDefault();
          onResize(width - step);
        }
      }}
    />
  );
}

/** The folded-away stat block pane: a thin rail that brings it back. */
function CollapsedInspectorRail({ onExpand }: { onExpand: () => void }) {
  return (
    <aside className="ck-pane ck-rail">
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        onClick={onExpand}
        title="Show the stat block pane"
        aria-label="Show the stat block pane"
      >
        «
      </button>
      <button
        type="button"
        className="panel-rail-label"
        onClick={onExpand}
        title="Show the stat block pane"
      >
        Stat block
      </button>
    </aside>
  );
}

/** Trackers, the scratchpad and the session log: a dock tab, or a phone's Log pane. */
function TrackersAndLog({
  prefs,
  onPrefs,
}: {
  /** Absent on the phone layout, where nothing about it is remembered. */
  prefs?: SidePanelPrefs;
  onPrefs?: (patch: Partial<SidePanelPrefs>) => void;
}) {
  const log = useStore((s) => s.log);
  const campaign = useStore(selectActiveCampaign);
  const upsertSessionNote = useStore((s) => s.upsertSessionNote);
  const pushToast = useStore((s) => s.pushToast);

  const promote = (entry: (typeof log)[number]) => {
    if (!campaign) return;
    const note = promoteLogToSessionNotes(
      campaign.sessionNotes ?? [],
      campaign.sessionNumber ?? 1,
      entry,
    );
    upsertSessionNote(note);
    pushToast('Pinned to Notes (left roster)');
  };

  const [localTab, setLocalTab] = useState<'scratch' | 'log'>('scratch');

  const logOpen = prefs?.logOpen ?? true;
  // The phone pane has no saved prefs: it keeps its tab for as long as it is open.
  const tab = prefs?.bottomTab ?? localTab;
  const setTab = (t: 'scratch' | 'log') =>
    onPrefs ? onPrefs({ bottomTab: t, logOpen: true }) : setLocalTab(t);
  const showLog = logOpen && tab === 'log';

  return (
      <div className="relative flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain">
        <TrackersPanel />
        <section
          className={`flex flex-col px-3 ${
            logOpen ? (tab === 'scratch' ? 'min-h-72 flex-1 py-3' : 'min-h-32 py-3') : 'shrink-0 py-2'
          }`}
        >
          <div className="mb-2 flex items-center gap-1" role="tablist" aria-label="Scratchpad and session log">
            {onPrefs && (
              <button
                type="button"
                className="section-title flex items-center text-left"
                aria-expanded={logOpen}
                onClick={() => onPrefs({ logOpen: !logOpen })}
                title={logOpen ? 'Fold this section away' : 'Show this section'}
                aria-label={logOpen ? 'Fold scratchpad and log' : 'Show scratchpad and log'}
              >
                <span aria-hidden>{logOpen ? '▾' : '▸'}</span>
              </button>
            )}
            {(
              [
                ['scratch', 'Scratchpad'],
                ['log', 'Session log'],
              ] as const
            ).map(([id, name]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                className={`section-title rounded px-1.5 py-0.5 transition-colors ${
                  tab === id ? 'text-text' : 'text-muted/70 hover:text-muted'
                }`}
                onClick={() => setTab(id)}
              >
                {name}
                {id === 'log' && tab !== 'log' && log.length > 0 && (
                  <span className="ml-1 font-normal normal-case tracking-normal text-muted">
                    ({log.length})
                  </span>
                )}
              </button>
            ))}
          </div>
          {logOpen && tab === 'scratch' && <ScratchpadPanel />}
          {/* Folded, the log is one line: just the latest thing that happened. */}
          {!logOpen && tab === 'log' && log.length > 0 && (
            <p
              className="-mt-1 truncate font-mono-stats text-[11px] text-muted"
              title={log[log.length - 1]!.message}
              aria-hidden
            >
              {log[log.length - 1]!.message}
            </p>
          )}
          {/*
            The log is the app's running narration — damage, saves, expiring
            conditions. Announcing it politely means a screen-reader user hears
            what the table just saw, instead of it being visual-only. Folding
            the log away, or switching to the scratchpad, hides it from sight
            only, so it keeps announcing.
          */}
          <div
            className={
              showLog
                ? 'min-h-0 flex-1 overflow-auto font-mono-stats text-[11px] tabular-nums'
                : 'sr-only'
            }
            role="log"
            // On the desktop the footer announces, whichever tab is open.
            aria-live={prefs ? 'off' : 'polite'}
            aria-relevant="additions"
            aria-label="Session log"
          >
            {log.length === 0 ? (
              <div className="flex items-center gap-2 text-muted">
                <Sprig />
                <p>No events yet.</p>
              </div>
            ) : (
              <ul className="space-y-0.5">
                {[...log].reverse().map((entry) => (
                  <li
                    key={entry.id}
                    className="group flex items-start gap-1 rounded px-1.5 py-0.5 text-muted transition-colors hover:bg-panel-2 hover:text-text"
                  >
                    <span className="min-w-0 flex-1">{entry.message}</span>
                    {campaign && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm shrink-0 opacity-0 group-hover:opacity-100"
                        title="Pin to session notes"
                        onClick={() => promote(entry)}
                      >
                        +
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>
  );
}

export default function App() {
  const [gallery, setGallery] = useState(
    () => window.location.hash === '#/dev/gallery',
  );
  const { configured, ready, session, localOnly } = useCloudAuth();

  useEffect(() => {
    const onHash = () => setGallery(window.location.hash === '#/dev/gallery');
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  if (gallery) {
    return (
      <LazyOverlay>
        <DevGallery
          onBack={() => {
            window.location.hash = '';
            setGallery(false);
          }}
        />
      </LazyOverlay>
    );
  }

  if (configured && !ready) {
    return <BootScreen message="Signing in…" />;
  }
  if (configured && !session && !localOnly) {
    return <LoginScreen />;
  }

  // Local-only skips the sync gate entirely — there is no session to sync with,
  // and the work done now is what the next sign-in pushes.
  if (localOnly) {
    return <TableApp />;
  }

  return (
    <CloudSyncGate>
      <TableApp />
    </CloudSyncGate>
  );
}

function TableApp() {
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [dockTab, setDockTab] = useState<DockTab>('combat');
  const [importing, setImporting] = useState(false);
  // Combat first: it is what the DM opens the app to do.
  const [mobilePane, setMobilePane] = useState<MobilePane>('combat');
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardForced, setWizardForced] = useState(false);
  /*
   * Primitives only. This component frames the whole table, and it used to
   * subscribe to the whole combat, campaign and settings objects, so every
   * hit point, condition and note re-rendered the roster, tracker and log
   * together. It only needs counts and flags; each of these selectors returns
   * a number or boolean, so zustand skips the render unless that value moved.
   */
  const combatStarted = useStore((s) => selectActiveCombat(s).started);
  const combatantCount = useStore((s) => selectActiveCombat(s).combatants.length);
  const hasEnemy = useStore((s) =>
    selectActiveCombat(s).combatants.some((c) => c.kind !== 'pc'),
  );
  const partyCount = useStore((s) => selectActiveCampaign(s)?.party.length ?? 0);
  const campaignCount = useStore((s) => s.campaigns.length);
  const onboardingComplete = useStore((s) => s.settings.onboardingComplete);
  const density = useStore((s) => s.settings.density);
  const theme = useStore((s) => s.settings.theme);
  const sharedScreen = useStore((s) => s.settings.sharedScreen);

  // First launch: no campaigns and wizard not finished/skipped.
  // Runs after cloud hydrate (this tree only mounts once the gate is ready).
  useEffect(() => {
    if (campaignCount === 0 && !onboardingComplete) {
      setWizardOpen(true);
      setWizardForced(false);
    }
  }, [campaignCount, onboardingComplete]);

  const openNewCampaignWizard = () => {
    setWizardForced(true);
    setWizardOpen(true);
  };

  const closeWizard = () => {
    setWizardOpen(false);
    setWizardForced(false);
  };

  const mode = deriveSessionMode(combatStarted, combatantCount, partyCount, hasEnemy);

  useEffect(() => {
    document.documentElement.dataset.density = density;
    document.documentElement.dataset.theme = theme;
    document.documentElement.dataset.shared = sharedScreen ? 'true' : 'false';
    document.documentElement.dataset.session = mode;
  }, [density, theme, sharedScreen, mode]);

  // Session-mode emphasis: a fight opens the combat dock, downtime the party.
  useEffect(() => {
    if (mode === 'combat') {
      setDockTab((t) => (t === 'party' || t === 'bestiary' ? 'combat' : t));
    } else if (mode === 'downtime') {
      setDockTab((t) => (t === 'bestiary' ? 'party' : t));
    }
  }, [mode]);

  const [sidePanel, setSidePanel] = useSidePanelPrefs();

  const openDock = (tab: DockTab) => {
    setImporting(false);
    setDockTab(tab);
    setSidePanel({ leftCollapsed: false });
  };

  const openCreatureSearch = () => {
    openDock('bestiary');
    // On a phone the roster is a separate pane, so bring it to the front.
    setMobilePane('roster');
    window.setTimeout(() => {
      document.getElementById('bestiary-search')?.focus();
    }, 50);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  /*
   * On a phone the three columns used to stack into a ~1,400px scroll with the
   * tracker 384px down the page — and in combat the roster rail is
   * `hidden md:flex`, so it vanished entirely with no touch control anywhere to
   * bring it back: a DM on a phone mid-fight could not add a monster or open a
   * party sheet. Below `md` this shows one pane at a time with a fixed bottom
   * bar, which is what "one hand free, mid-sentence" actually needs.
   */
  const narrow = useMediaQuery(NARROW_QUERY);
  const mobile = narrow && !sharedScreen;
  /*
   * The stat block gets its own pane only where there is room for three; on a
   * smaller window it opens as a dialog, the way it does on a phone.
   */
  const roomForInspector = useMediaQuery(INSPECTOR_QUERY) && !sharedScreen;
  const inspectorOpen = roomForInspector && !sidePanel.collapsed;
  const rightWidth = sidePanel.collapsed ? '2.75rem' : `${sidePanel.width}px`;
  const leftWidth = sidePanel.leftCollapsed ? '3rem' : `${sidePanel.leftWidth}px`;

  if (mobile) {
    return (
      <div className="flex h-full flex-col">
        <StorageBanner />
        <LocalOnlyBanner />
        <CampaignStrip
          onNewCampaign={openNewCampaignWizard}
          onOpenPalette={() => setPaletteOpen(true)}
        />
        <div className="flex min-h-0 flex-1 flex-col">
          {mobilePane === 'roster' && (
            <DmDock
              tab={dockTab}
              setTab={openDock}
              onStartWizard={openNewCampaignWizard}
            />
          )}
          {mobilePane === 'combat' && (
            <InitiativeTracker
              onFocusSearch={openCreatureSearch}
              onOpenBestiary={openCreatureSearch}
            />
          )}
          {mobilePane === 'log' && (
            <aside className="rail flex min-h-0 flex-1 flex-col">
              <TrackersAndLog />
            </aside>
          )}
        </div>
        <MobileTabBar
          pane={mobilePane}
          onSelect={setMobilePane}
          combatantCount={combatantCount}
          inCombat={combatStarted}
        />
        <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
        <ToastHost />
        <UndoBar />
        {wizardOpen && (
          <LazyOverlay>
            <FirstCampaignWizard forceOpen={wizardForced} onClose={closeWizard} />
          </LazyOverlay>
        )}
      </div>
    );
  }

  return (
    <div className={`ck-shell ${sharedScreen ? 'is-shared-shell' : ''}`}>
      <StorageBanner />
      <LocalOnlyBanner />
      <CampaignStrip
        onNewCampaign={openNewCampaignWizard}
        onOpenPalette={() => setPaletteOpen(true)}
        onOpenNotes={() => openDock('notes')}
      />
      <div
        className={`ck-workspace ${roomForInspector ? 'has-inspector' : ''} ${
          sharedScreen ? 'is-shared' : ''
        }`}
        data-panel-grid
        style={{ '--right-w': rightWidth, '--left-w': leftWidth } as CSSProperties}
      >
        {!sharedScreen && (
          <DmDock
            tab={dockTab}
            setTab={openDock}
            collapsed={sidePanel.leftCollapsed}
            onExpand={() => setSidePanel({ leftCollapsed: false })}
            onCollapse={() => setSidePanel({ leftCollapsed: true })}
            onStartWizard={openNewCampaignWizard}
            importing={importing}
            onImport={() => {
              openDock('party');
              setImporting(true);
            }}
            width={sidePanel.leftWidth}
            onResize={(leftWidth) => setSidePanel({ leftWidth })}
            prefs={sidePanel}
            onPrefs={setSidePanel}
          />
        )}
        <InitiativeTracker
          cockpit
          onFocusSearch={openCreatureSearch}
          onOpenBestiary={openCreatureSearch}
          inspector={
            inspectorOpen
              ? {
                  onHide: () => setSidePanel({ collapsed: true }),
                  handle: (
                    <PanelResizeHandle
                      edge="left"
                      label="Resize the stat block pane"
                      width={sidePanel.width}
                      defaultWidth={SIDE_PANEL_DEFAULT.width}
                      onResize={(width) => setSidePanel({ width })}
                      onSnapClosed={() => setSidePanel({ collapsed: true })}
                    />
                  ),
                }
              : undefined
          }
        />
        {roomForInspector && !inspectorOpen && (
          <CollapsedInspectorRail onExpand={() => setSidePanel({ collapsed: false })} />
        )}
      </div>
      {!sharedScreen && (
        <CockpitFooter
          onOpenLog={() => {
            openDock('trackers');
            setSidePanel({ bottomTab: 'log', logOpen: true });
          }}
        />
      )}
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
      <ToastHost />
      {wizardOpen && (
        <LazyOverlay>
          <FirstCampaignWizard forceOpen={wizardForced} onClose={closeWizard} />
        </LazyOverlay>
      )}
    </div>
  );
}

/**
 * Fixed, thumb-reachable, and always present — the roster must never become
 * unreachable again. Sits above the iOS home indicator via the safe-area inset.
 */
function MobileTabBar({
  pane,
  onSelect,
  combatantCount,
  inCombat,
}: {
  pane: MobilePane;
  onSelect: (p: MobilePane) => void;
  combatantCount: number;
  inCombat: boolean;
}) {
  const tabs: { id: MobilePane; label: string; badge?: string }[] = [
    { id: 'roster', label: 'Roster' },
    {
      id: 'combat',
      label: inCombat ? 'Combat' : 'Tracker',
      badge: combatantCount > 0 ? String(combatantCount) : undefined,
    },
    { id: 'log', label: 'Log' },
  ];

  return (
    <nav
      className="tabbar-mobile grid shrink-0 grid-cols-3 border-t border-border bg-panel/95"
      aria-label="Main sections"
    >
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          aria-current={pane === t.id ? 'page' : undefined}
          className={`flex min-h-12 items-center justify-center gap-1.5 text-xs font-medium transition-colors ${
            pane === t.id
              ? 'border-t-2 border-accent text-accent'
              : 'border-t-2 border-transparent text-muted'
          }`}
          onClick={() => onSelect(t.id)}
        >
          {t.label}
          {t.badge && (
            <span className="font-mono-stats tabular-nums opacity-70">
              {t.badge}
            </span>
          )}
        </button>
      ))}
    </nav>
  );
}
