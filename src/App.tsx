import { useEffect, useRef, useState, type CSSProperties } from 'react';
import {
  BookOpen,
  Calculator,
  ChevronDown,
  ChevronRight,
  FolderKanban,
  FolderOpen,
  LogOut,
  Moon,
  MoreHorizontal,
  PanelLeftClose,
  PanelRightClose,
  PanelRightOpen,
  Pin,
  Plus,
  Rows3,
  ScrollText,
  Search,
  Settings,
  Skull,
  Sparkles,
  Store,
  Sun,
  Swords,
  Timer,
  UserCheck,
  Users,
} from 'lucide-react';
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
import { ToastHost } from './components/ToastHost';
import { promoteLogToSessionNotes } from './lib/session-notes';
import { seedDemoFightIfEmpty } from './lib/demo-fight';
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
import { NARROW_QUERY, useMediaQuery } from './lib/use-media-query';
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
import { getSystemAdapter } from './systems';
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
type RosterSection = 'players' | 'npcs' | 'shops' | 'bestiary' | 'spells' | 'notes';

const SECTION_META: Record<
  RosterSection,
  { label: string; shortLabel: string; ariaLabel: string }
> = {
  players: { label: 'Party', shortLabel: 'Party', ariaLabel: 'Players & characters' },
  npcs: { label: 'NPCs', shortLabel: 'NPCs', ariaLabel: 'NPC roster' },
  shops: { label: 'Shops', shortLabel: 'Shops', ariaLabel: 'Shops & merchants' },
  bestiary: { label: 'Bestiary', shortLabel: 'Bestiary', ariaLabel: 'Bestiary & creatures' },
  spells: { label: 'Spells', shortLabel: 'Spells', ariaLabel: 'Spell library' },
  notes: { label: 'Session Notes', shortLabel: 'Notes', ariaLabel: 'Session notes' },
};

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
}: {
  onNewCampaign: () => void;
  onOpenPalette: () => void;
}) {
  const campaigns = useStore((s) => s.campaigns);
  const activeCampaignId = useStore((s) => s.activeCampaignId);
  const setActiveCampaign = useStore((s) => s.setActiveCampaign);
  const theme = useStore((s) => s.settings.theme);
  const updateSettings = useStore((s) => s.updateSettings);
  const active = campaigns.find((c) => c.id === activeCampaignId);
  const adapter = active ? getSystemAdapter(active.system) : null;
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [managerOpen, setManagerOpen] = useState(false);
  // The open campaign stays listed even if archived, so the select can show it.
  const listed = campaigns.filter((c) => !c.archived || c.id === activeCampaignId);
  const archivedCount = campaigns.filter((c) => c.archived).length;
  const isNight = theme === 'night';

  return (
    <>
      <header className="rail flex min-h-12 shrink-0 items-center justify-between gap-2 border-b border-border px-3 py-1.5 sm:px-4">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <SproutMark size={24} className="shrink-0" />
          <label className="group relative flex min-w-0 max-w-xs items-center">
            <span className="sr-only">Campaign</span>
            <select
              className="max-w-full min-w-0 cursor-pointer appearance-none truncate rounded-md border border-transparent bg-transparent py-1 pr-6 pl-1.5 font-display text-base font-semibold text-text outline-none transition-colors hover:border-border hover:bg-panel-2 focus:border-accent/50 focus:bg-panel-2"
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
            <ChevronDown
              size={14}
              aria-hidden
              className="pointer-events-none absolute right-1.5 text-muted transition-colors group-hover:text-accent"
            />
          </label>
          {adapter && (
            <span className="hidden items-center gap-2 text-xs text-muted sm:inline-flex">
              <span className="h-3.5 w-px bg-border" aria-hidden />
              <span className="whitespace-nowrap font-medium">
                {adapter.label}
              </span>
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <CloudStatusPill />
          <button
            type="button"
            className="btn btn-sm shared-hide hidden sm:inline-flex text-muted hover:text-text"
            title="Command palette (Ctrl+K)"
            onClick={onOpenPalette}
          >
            <Search size={13} aria-hidden />
            <span className="hidden md:inline text-xs font-normal">Command…</span>
            <kbd className="ml-0.5 rounded border border-border bg-surface/70 px-1 py-0.5 font-mono-stats text-[10px] leading-none text-muted">
              Ctrl+K
            </kbd>
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm shared-hide"
            title={isNight ? 'Switch to light mode' : 'Switch to dark mode'}
            aria-label={isNight ? 'Switch to light mode' : 'Switch to dark mode'}
            onClick={() => updateSettings({ theme: isNight ? 'day' : 'night' })}
          >
            {isNight ? <Sun size={15} aria-hidden /> : <Moon size={15} aria-hidden />}
          </button>
          <HeaderOverflow
            hasCampaign={Boolean(active)}
            onNewCampaign={onNewCampaign}
            onOpenSettings={() => setSettingsOpen(true)}
            onManageCampaigns={() => setManagerOpen(true)}
          />
        </div>
      </header>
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
        <MoreHorizontal size={16} aria-hidden />
      </button>
      {open && (
        <div
          role="menu"
          className="card menu-pop-in absolute right-0 z-40 mt-1.5 min-w-52 overflow-hidden border-border-strong py-1 shadow-2xl"
        >
          <button
            type="button"
            role="menuitem"
            className="btn btn-ghost w-full justify-start rounded-none px-3 py-2 text-xs"
            onClick={() => {
              setOpen(false);
              onNewCampaign();
            }}
          >
            <Plus size={14} className="text-accent" aria-hidden />
            New campaign
          </button>
          <button
            type="button"
            role="menuitem"
            className="btn btn-ghost w-full justify-start rounded-none px-3 py-2 text-xs"
            onClick={() => {
              setOpen(false);
              onManageCampaigns();
            }}
          >
            <FolderKanban size={14} className="text-muted" aria-hidden />
            Manage campaigns
          </button>
          {hasCampaign && (
            <button
              type="button"
              role="menuitem"
              className="btn btn-ghost w-full justify-start rounded-none px-3 py-2 text-xs"
              onClick={() => {
                setOpen(false);
                onOpenSettings();
              }}
            >
              <Settings size={14} className="text-muted" aria-hidden />
              Campaign settings
            </button>
          )}
          <div className="my-1 border-t border-border/70" role="separator" />
          <button
            type="button"
            role="menuitem"
            className="btn btn-ghost w-full justify-start rounded-none px-3 py-2 text-xs"
            onClick={() =>
              updateSettings({
                theme: settings.theme === 'night' ? 'day' : 'night',
              })
            }
          >
            {settings.theme === 'night' ? (
              <Sun size={14} className="text-muted" aria-hidden />
            ) : (
              <Moon size={14} className="text-muted" aria-hidden />
            )}
            {settings.theme === 'night' ? 'Light theme' : 'Dark theme'}
          </button>
          {hasCampaign && (
            <button
              type="button"
              role="menuitem"
              className="btn btn-ghost w-full justify-start rounded-none px-3 py-2 text-xs"
              onClick={() =>
                updateSettings({
                  density:
                    settings.density === 'compact' ? 'comfortable' : 'compact',
                })
              }
            >
              <Rows3 size={14} className="text-muted" aria-hidden />
              {settings.density === 'compact'
                ? 'Comfortable density'
                : 'Compact density'}
            </button>
          )}
          {configured && session && (
            <>
              <div className="my-1 border-t border-border/70" role="separator" />
              <button
                type="button"
                role="menuitem"
                className="btn btn-ghost w-full justify-start rounded-none px-3 py-2 text-xs text-damage"
                title={email ? `Signed in as ${email}` : 'Sign out'}
                onClick={() => {
                  setOpen(false);
                  setSignOutOpen(true);
                }}
              >
                <LogOut size={14} aria-hidden />
                Sign out
              </button>
            </>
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

function LeftColumn({
  section,
  setSection,
  collapsed,
  onExpand,
  onCollapse,
  onStartWizard,
  width,
  onResize,
  isMobile = false,
}: {
  section: RosterSection;
  setSection: (s: RosterSection) => void;
  collapsed: boolean;
  onExpand?: () => void;
  onCollapse?: () => void;
  onStartWizard: () => void;
  /** Desktop only: drag the roster's right edge to resize it. */
  width?: number;
  onResize?: (width: number) => void;
  isMobile?: boolean;
}) {
  const active = useStore(selectActiveCampaign);
  const adapter = active ? getSystemAdapter(active.system) : null;

  const navItems: {
    id: RosterSection;
    label: string;
    shortLabel: string;
    icon: typeof Users;
    count: number | null;
  }[] = [
    {
      id: 'players',
      label: 'Party',
      shortLabel: 'Party',
      icon: Users,
      count: active && active.party.length > 0 ? active.party.length : null,
    },
    {
      id: 'npcs',
      label: 'NPCs',
      shortLabel: 'NPCs',
      icon: UserCheck,
      count: active && active.npcs.length > 0 ? active.npcs.length : null,
    },
    {
      id: 'shops',
      label: 'Shops',
      shortLabel: 'Shops',
      icon: Store,
      count:
        active && (active.vendors ?? []).length > 0
          ? (active.vendors ?? []).length
          : null,
    },
    {
      id: 'bestiary',
      label: 'Bestiary',
      shortLabel: 'Bestiary',
      icon: Skull,
      count: null,
    },
    {
      id: 'spells',
      label: 'Spells',
      shortLabel: 'Spells',
      icon: Sparkles,
      count: null,
    },
    {
      id: 'notes',
      label: 'Session Notes',
      shortLabel: 'Notes',
      icon: BookOpen,
      count:
        active && (active.sessionNotes ?? []).length > 0
          ? (active.sessionNotes ?? []).length
          : null,
    },
  ];

  const handleRailClick = (id: RosterSection) => {
    if (!collapsed && section === id && onCollapse) {
      onCollapse();
      return;
    }
    setSection(id);
    if (collapsed) onExpand?.();
  };

  if (!isMobile && collapsed) {
    return (
      <nav
        className="activity-rail hidden md:flex"
        aria-label="Workspace navigation"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const isCurrent = section === item.id;
          return (
            <button
              key={item.id}
              type="button"
              className="activity-btn"
              aria-pressed={false}
              data-last={isCurrent || undefined}
              title={
                item.count != null
                  ? `${item.label} (${item.count}) — click to open`
                  : `${item.label} — click to open`
              }
              aria-label={item.label}
              onClick={() => handleRailClick(item.id)}
            >
              <Icon size={17} strokeWidth={1.75} aria-hidden />
              <span className="activity-btn-label">{item.shortLabel}</span>
              {item.count != null && (
                <span className="activity-badge">{item.count}</span>
              )}
            </button>
          );
        })}
      </nav>
    );
  }

  return (
    <div className="relative flex min-h-0 flex-1 md:flex-none">
      {/* Desktop persistent left icon dock */}
      {!isMobile && (
        <nav
          className="activity-rail hidden md:flex"
          aria-label="Workspace navigation"
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const isCurrent = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className="activity-btn"
                aria-pressed={isCurrent}
                title={
                  item.count != null
                    ? `${item.label} (${item.count})`
                    : item.label
                }
                aria-label={item.label}
                onClick={() => handleRailClick(item.id)}
              >
                <Icon size={17} strokeWidth={1.75} aria-hidden />
                <span className="activity-btn-label">{item.shortLabel}</span>
                {item.count != null && (
                  <span className="activity-badge">{item.count}</span>
                )}
              </button>
            );
          })}
        </nav>
      )}

      <aside className="rail relative flex min-h-0 min-w-0 flex-1 flex-col border-r border-border">
        {!isMobile && width != null && onResize && onCollapse && (
          <PanelResizeHandle
            edge="right"
            label="Resize campaign drawer"
            width={width}
            onResize={onResize}
            onSnapClosed={onCollapse}
          />
        )}

        {/* Drawer header */}
        <div className="shrink-0 border-b border-border px-3.5 py-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="truncate font-display text-[15px] font-semibold text-text">
              {SECTION_META[section].label}
            </h2>
            {onCollapse && (
              <button
                type="button"
                className="btn btn-ghost btn-sm text-muted hover:text-text"
                title="Collapse sidebar"
                aria-label="Collapse sidebar"
                onClick={onCollapse}
              >
                <PanelLeftClose size={15} aria-hidden />
              </button>
            )}
          </div>

          {/* Mobile section selector strip */}
          {isMobile && active && (
            <div
              className="mt-2.5 flex gap-1 overflow-x-auto pb-0.5"
              role="tablist"
              aria-label="Campaign sections"
            >
              {navItems.map((item) => {
                const Icon = item.icon;
                const selected = section === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                      selected
                        ? 'border-accent/45 bg-accent/12 text-accent'
                        : 'border-border/80 bg-panel-2/60 text-muted hover:text-text'
                    }`}
                    onClick={() => setSection(item.id)}
                  >
                    <Icon size={13} aria-hidden />
                    <span>{item.shortLabel}</span>
                    {item.count != null && (
                      <span className="font-mono-stats text-[10px] tabular-nums opacity-75">
                        {item.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Drawer content */}
        <div className="relative flex min-h-0 flex-1 flex-col overflow-auto p-3 text-sm">
          {!active || !adapter ? (
            <div className="flex flex-col items-center px-3 py-10 text-center">
              <BloomCluster />
              <p className="mt-3 text-xs leading-relaxed text-muted">
                Create or select a campaign to manage your party, NPCs, shops,
                bestiary, spells, and notes.
              </p>
              <button
                type="button"
                className="btn btn-accent mt-4"
                onClick={onStartWizard}
              >
                <Plus size={14} aria-hidden />
                Get started
              </button>
            </div>
          ) : (
            <section
              key={section}
              className="panel-enter flex min-h-0 flex-1 flex-col"
              aria-label={SECTION_META[section].ariaLabel}
            >
              {section === 'players' && <PartyPanel />}
              {section === 'npcs' && <NpcPanel />}
              {section === 'shops' && <VendorPanel />}
              {section === 'bestiary' && <BestiaryPanel />}
              {section === 'spells' && <SpellsPanel />}
              {section === 'notes' && <NotesPanel />}
            </section>
          )}
        </div>
      </aside>
    </div>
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
  onResize,
  onSnapClosed,
}: {
  /** Which edge of its panel the grip sits on: the side facing the tracker. */
  edge: 'left' | 'right';
  label: string;
  width: number;
  onResize: (width: number) => void;
  onSnapClosed: () => void;
}) {
  const drag = useRef<{
    x: number;
    width: number;
    live: number;
    grid: HTMLElement | null;
  } | null>(null);
  const sign = edge === 'left' ? -1 : 1;
  const cssVar = edge === 'left' ? '--right-w' : '--left-w';
  const grow = edge === 'left' ? 'ArrowLeft' : 'ArrowRight';
  const shrink = edge === 'left' ? 'ArrowRight' : 'ArrowLeft';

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
          d.grid?.style.setProperty(cssVar, `${d.width}px`);
          onSnapClosed();
          return;
        }
        d.live = clampSidePanelWidth(raw);
        d.grid?.style.setProperty(cssVar, `${d.live}px`);
      }}
      onPointerUp={(e) => end(e.currentTarget, e.pointerId)}
      onPointerCancel={(e) => end(e.currentTarget, e.pointerId)}
      onDoubleClick={() => onResize(SIDE_PANEL_DEFAULT.width)}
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

/** The folded-away right utility panel: a sleek rail that expands it. */
function CollapsedRightRail({
  logCount,
  onExpand,
}: {
  logCount: number;
  onExpand: () => void;
}) {
  return (
    <aside className="rail flex min-h-0 flex-col items-center gap-3 border-l border-border py-3">
      <button
        type="button"
        className="btn btn-ghost btn-sm text-muted hover:text-accent"
        onClick={onExpand}
        title="Show trackers, scratchpad, and log"
        aria-label="Show trackers, scratchpad, and log"
      >
        <PanelRightOpen size={16} aria-hidden />
      </button>
      <button
        type="button"
        className="panel-rail-label"
        onClick={onExpand}
        title="Show trackers, scratchpad, and log"
      >
        Trackers · Log{logCount > 0 ? ` (${logCount})` : ''}
      </button>
    </aside>
  );
}

function RightColumn({
  prefs,
  onPrefs,
}: {
  /** Absent on the phone layout, where the panel is a whole pane of its own. */
  prefs?: SidePanelPrefs;
  onPrefs?: (patch: Partial<SidePanelPrefs>) => void;
} = {}) {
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
    pushToast('Pinned to Session Notes');
  };

  const [localTab, setLocalTab] = useState<'scratch' | 'log'>('scratch');

  const resizable = prefs && onPrefs;
  if (resizable && prefs.collapsed) {
    return (
      <CollapsedRightRail
        logCount={log.length}
        onExpand={() => onPrefs({ collapsed: false })}
      />
    );
  }
  const logOpen = prefs?.logOpen ?? true;
  const tab = prefs?.bottomTab ?? localTab;
  const setTab = (t: 'scratch' | 'log') =>
    onPrefs ? onPrefs({ bottomTab: t, logOpen: true }) : setLocalTab(t);
  const showLog = logOpen && tab === 'log';

  return (
    <aside className="rail relative flex min-h-0 flex-col border-l border-border">
      {resizable && (
        <PanelResizeHandle
          edge="left"
          label="Resize trackers and session log"
          width={prefs.width}
          onResize={(width) => onPrefs({ width })}
          onSnapClosed={() => onPrefs({ collapsed: true })}
        />
      )}
      <div className="relative flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain">
        <TrackersPanel
          trailing={
            resizable && (
              <button
                type="button"
                className="btn btn-ghost btn-sm text-muted hover:text-text"
                onClick={() => onPrefs({ collapsed: true })}
                title="Hide trackers and session log"
                aria-label="Hide trackers and session log"
              >
                <PanelRightClose size={15} aria-hidden />
              </button>
            )
          }
        />
        <section
          className={`flex flex-col px-3 ${
            logOpen
              ? tab === 'scratch'
                ? 'min-h-72 flex-1 py-3'
                : 'min-h-32 py-3'
              : 'shrink-0 py-2'
          }`}
        >
          <div className="mb-2.5 flex items-center gap-1.5">
            {onPrefs && (
              <button
                type="button"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted transition-colors hover:bg-panel-2 hover:text-text"
                aria-expanded={logOpen}
                onClick={() => onPrefs({ logOpen: !logOpen })}
                title={logOpen ? 'Fold this section away' : 'Show this section'}
                aria-label={
                  logOpen ? 'Fold scratchpad and log' : 'Show scratchpad and log'
                }
              >
                {logOpen ? (
                  <ChevronDown size={14} aria-hidden />
                ) : (
                  <ChevronRight size={14} aria-hidden />
                )}
              </button>
            )}
            <div
              className="seg flex-1 grid-cols-2"
              role="tablist"
              aria-label="Scratchpad and session log"
            >
              {(
                [
                  ['scratch', 'Scratchpad', Calculator],
                  ['log', 'Log', ScrollText],
                ] as const
              ).map(([id, name, Icon]) => {
                const selected = tab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    className="seg-item inline-flex items-center justify-center gap-1.5"
                    onClick={() => setTab(id)}
                  >
                    <Icon size={12} aria-hidden />
                    <span>{name}</span>
                    {id === 'log' && log.length > 0 && (
                      <span className="font-mono-stats text-[10px] font-normal tabular-nums opacity-75">
                        {log.length}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
          {logOpen && tab === 'scratch' && (
            <div className="panel-enter flex min-h-0 flex-1 flex-col">
              <ScratchpadPanel />
            </div>
          )}
          {!logOpen && tab === 'log' && log.length > 0 && (
            <p
              className="-mt-1 truncate font-mono-stats text-[11px] text-muted"
              title={log[log.length - 1]!.message}
              aria-hidden
            >
              {log[log.length - 1]!.message}
            </p>
          )}
          <div
            className={
              showLog
                ? 'min-h-0 flex-1 overflow-auto font-mono-stats text-[11px] tabular-nums'
                : 'sr-only'
            }
            role="log"
            aria-live="polite"
            aria-relevant="additions"
            aria-label="Session log"
          >
            {log.length === 0 ? (
              <div className="flex items-center gap-2 py-2 text-muted">
                <Sprig />
                <p>No combat events recorded yet.</p>
              </div>
            ) : (
              <ul className="space-y-0.5">
                {[...log].reverse().map((entry) => (
                  <li
                    key={entry.id}
                    className="group flex items-start gap-1.5 rounded-md px-2 py-1 text-muted transition-colors hover:bg-panel-2 hover:text-text"
                  >
                    <span className="min-w-0 flex-1 leading-snug">
                      {entry.message}
                    </span>
                    {campaign && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm shrink-0 opacity-0 transition-opacity group-hover:opacity-100 focus:opacity-100"
                        title="Pin to session notes"
                        aria-label="Pin to session notes"
                        onClick={() => promote(entry)}
                      >
                        <Pin size={11} aria-hidden />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>
    </aside>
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
  const [section, setSection] = useState<RosterSection>('players');
  const [rosterExpanded, setRosterExpanded] = useState(
    () =>
      useStore.getState().campaigns.length === 0 &&
      !useStore.getState().settings.onboardingComplete,
  );
  // Combat first: it is what the DM opens the app to do.
  const [mobilePane, setMobilePane] = useState<MobilePane>('combat');
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardForced, setWizardForced] = useState(false);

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

  // First launch in preview: seed a live playable test encounter right away
  // so the table opens ready to test without a setup wizard wall.
  useEffect(() => {
    if (campaignCount === 0 && !onboardingComplete) {
      seedDemoFightIfEmpty();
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

  // Session-mode emphasis: combat → bestiary; downtime → players.
  const [prevModeState, setPrevModeState] = useState({ mode, partyCount });
  if (prevModeState.mode !== mode || prevModeState.partyCount !== partyCount) {
    setPrevModeState({ mode, partyCount });
    if (mode === 'combat' || (mode === 'setup' && partyCount > 0)) {
      if (section === 'players') setSection('bestiary');
    } else if (mode === 'downtime') {
      if (section === 'bestiary') setSection('players');
    }
    if (mode !== 'combat' && rosterExpanded) {
      setRosterExpanded(false);
    }
  }

  useEffect(() => {
    document.documentElement.dataset.density = density;
    document.documentElement.dataset.theme = theme;
    document.documentElement.dataset.shared = sharedScreen ? 'true' : 'false';
    document.documentElement.dataset.session = mode;
  }, [density, theme, sharedScreen, mode]);

  const openCreatureSearch = () => {
    setSection('bestiary');
    setRosterExpanded(true);
    setSidePanel({ leftCollapsed: false });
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

  const [sidePanel, setSidePanel] = useSidePanelPrefs();
  const rosterCollapsed =
    (mode === 'combat' && !rosterExpanded) || sidePanel.leftCollapsed;
  const gridClass = sharedScreen
    ? 'grid min-h-0 flex-1 grid-cols-1'
    : rosterCollapsed
      ? 'grid min-h-0 flex-1 grid-cols-1 grid-rows-[minmax(32rem,1fr)_minmax(36rem,1fr)] overflow-y-auto md:grid-cols-[4rem_1fr_var(--right-w)] md:grid-rows-1 md:overflow-hidden'
      : 'grid min-h-0 flex-1 grid-cols-1 grid-rows-[minmax(24rem,1fr)_minmax(32rem,1fr)_minmax(36rem,1fr)] overflow-y-auto md:grid-cols-[calc(4rem+var(--left-w))_1fr_var(--right-w)] md:grid-rows-1 md:overflow-hidden';

  const narrow = useMediaQuery(NARROW_QUERY);
  const mobile = narrow && !sharedScreen;
  const rightWidth = sidePanel.collapsed ? '2.75rem' : `${sidePanel.width}px`;
  const leftWidth = `${sidePanel.leftWidth}px`;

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
            <LeftColumn
              section={section}
              setSection={setSection}
              collapsed={false}
              onStartWizard={openNewCampaignWizard}
              isMobile
            />
          )}
          {mobilePane === 'combat' && (
            <InitiativeTracker
              onFocusSearch={openCreatureSearch}
              onOpenBestiary={openCreatureSearch}
            />
          )}
          {mobilePane === 'log' && <RightColumn />}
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
    <div className="flex h-full flex-col">
      <StorageBanner />
      <LocalOnlyBanner />
      <CampaignStrip
        onNewCampaign={openNewCampaignWizard}
        onOpenPalette={() => setPaletteOpen(true)}
      />
      <div
        className={gridClass}
        data-panel-grid
        style={{ '--right-w': rightWidth, '--left-w': leftWidth } as CSSProperties}
      >
        {!sharedScreen && (
          <LeftColumn
            section={section}
            setSection={setSection}
            collapsed={rosterCollapsed}
            onExpand={() => {
              setRosterExpanded(true);
              setSidePanel({ leftCollapsed: false });
            }}
            onCollapse={
              rosterCollapsed
                ? undefined
                : mode === 'combat'
                  ? () => setRosterExpanded(false)
                  : () => setSidePanel({ leftCollapsed: true })
            }
            onStartWizard={openNewCampaignWizard}
            width={sidePanel.leftWidth}
            onResize={(leftWidth) => setSidePanel({ leftWidth })}
          />
        )}
        <InitiativeTracker
          onFocusSearch={openCreatureSearch}
          onOpenBestiary={openCreatureSearch}
        />
        {!sharedScreen && <RightColumn prefs={sidePanel} onPrefs={setSidePanel} />}
      </div>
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
  const tabs: {
    id: MobilePane;
    label: string;
    icon: typeof FolderOpen;
    badge?: string;
  }[] = [
    { id: 'roster', label: 'Roster', icon: FolderOpen },
    {
      id: 'combat',
      label: inCombat ? 'Combat' : 'Tracker',
      icon: Swords,
      badge: combatantCount > 0 ? String(combatantCount) : undefined,
    },
    { id: 'log', label: 'Tools', icon: Timer },
  ];

  return (
    <nav
      className="tabbar-mobile grid shrink-0 grid-cols-3 border-t border-border bg-panel/95"
      aria-label="Main sections"
    >
      {tabs.map((t) => {
        const Icon = t.icon;
        return (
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
            <Icon size={15} aria-hidden />
            <span>{t.label}</span>
            {t.badge && (
              <span className="font-mono-stats tabular-nums opacity-75">
                {t.badge}
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );
}
