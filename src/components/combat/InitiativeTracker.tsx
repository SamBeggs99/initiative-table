import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
} from 'react';
import {
  ArrowDownWideNarrow,
  BookMarked,
  ChevronDown,
  ChevronLeft,
  Download,
  Eraser,
  FileText,
  Flame,
  Heart,
  Keyboard,
  LogOut,
  Monitor,
  Play,
  Plus,
  ShieldAlert,
  SkipForward,
  Sparkles,
  Square,
  Swords,
  Trash2,
  X,
} from 'lucide-react';
import { lazyRetry } from '../../lib/lazy-retry';
import { getSystemAdapter } from '../../systems';
import {
  selectActiveCampaign,
  selectActiveCombat,
  useStore,
} from '../../store';
import { assignIdentityHues, hueHex } from '../../lib/identity';
import { downloadText, sessionLogToMarkdown } from '../../lib/session-log';
import { pendingLoot } from '../../lib/loot';
import { hitEffect } from '../../lib/hit-effects';
import { resolveHpField, applyTempHp } from '../../lib/combat';
import { resolveCombatantPortrait } from '../../lib/portrait';
import { spendActionsRemaining, type ActionCost } from '../../lib/pf2e-actions';
import { arrivalsAwaitingInitiative } from '../../lib/turn-order';
import { loadTestFight } from '../../lib/demo-fight';
import {
  formatActionReference,
  formatSwingLogLine,
  rollCombatAction,
  type ActionRollSummary,
} from '../../lib/action-roll';
import {
  combatRowScale,
  computeCombatHudSummary,
  threatBadgeTone,
} from '../../lib/combat-hud';
import {
  subscribeCombatFlash,
  useCombatSelection,
} from '../../lib/combat-selection';
import type { AdvantageMode } from '../../lib/dice';
import { newId } from '../../lib/uuid';
import type { Entry } from '../../types';
import { LazyOverlay } from '../ui/LazyOverlay';
import { BloomCluster } from '../ornament/Botanical';
import { ActionRollTray } from './ActionRollTray';
import { BulkSaveDialog } from './BulkSaveDialog';
import { CombatantRow } from './CombatantRow';
import { HpFieldLegend } from './HpFieldLegend';
import { CombatLootPanel } from './CombatLootPanel';
import { ConcentrationBanner } from './ConcentrationBanner';
import { DamageTypeSelect } from './DamageTypeSelect';
import { InitiativePrompt } from './InitiativePrompt';
import { MonsterManualDrawer } from './MonsterManualDrawer';
import { useRowDrag } from './useRowDrag';
import { ConditionDialog } from '../ui/AskDialog';
import { Modal } from '../ui/Modal';
import { useDialog } from '../ui/useDialog';

const EncounterLibrary = lazyRetry(() =>
  import('../EncounterLibrary').then((m) => ({ default: m.EncounterLibrary })),
);

const SHORTCUTS: { keys: string; action: string }[] = [
  { keys: 'Space / →', action: 'Next turn' },
  { keys: '←', action: 'Previous turn' },
  { keys: 'j / k', action: 'Move keyboard focus (does not check boxes)' },
  { keys: 'Alt+↑ / Alt+↓', action: 'Move the focused combatant up or down the order' },
  { keys: 'i / Enter', action: 'Open stats for focused combatant' },
  { keys: 'd / h', action: 'Focus HP field (selection bar if boxed)' },
  { keys: 's', action: 'Bulk save (when selected)' },
  { keys: '/', action: 'Search creatures (opens Library)' },
  { keys: 'Ctrl+K', action: 'Command palette' },
  { keys: 'Ctrl+K → clear', action: 'Clear encounter (party stays)' },
  { keys: 'Ctrl+Z', action: 'Undo HP change (stack, up to 20)' },
  { keys: '?', action: 'This cheat sheet' },
];


export function InitiativeTracker({
  onFocusSearch,
  onOpenBestiary,
}: {
  onFocusSearch?: () => void;
  onOpenBestiary?: () => void;
}) {
  const combat = useStore(selectActiveCombat);
  const campaign = useStore(selectActiveCampaign);
  const settings = useStore((s) => s.settings);
  const hasCampaign = useStore((s) => s.activeCampaignId !== null);

  const startCombat = useStore((s) => s.startCombat);
  const openInitiativePrompt = useStore((s) => s.openInitiativePrompt);
  const closeInitiativePrompt = useStore((s) => s.closeInitiativePrompt);
  const initiativePromptOpen = useStore((s) => s.initiativePromptOpen);
  const endCombat = useStore((s) => s.endCombat);
  const awardAllLoot = useStore((s) => s.awardAllLoot);
  const clearEncounter = useStore((s) => s.clearEncounter);
  const endSession = useStore((s) => s.endSession);
  const nextTurn = useStore((s) => s.nextTurn);
  const prevTurn = useStore((s) => s.prevTurn);
  const sortByInitiative = useStore((s) => s.sortByInitiative);
  const moveCombatant = useStore((s) => s.moveCombatant);
  const updateCombatant = useStore((s) => s.updateCombatant);
  const applyDamage = useStore((s) => s.applyDamage);
  const applyHealing = useStore((s) => s.applyHealing);
  const setTempHp = useStore((s) => s.setTempHp);
  const removeCombatant = useStore((s) => s.removeCombatant);
  const setPartyMemberBenched = useStore((s) => s.setPartyMemberBenched);
  const seatArrivals = useStore((s) => s.seatArrivals);
  const reviveCombatant = useStore((s) => s.reviveCombatant);
  const rollDeathSave = useStore((s) => s.rollDeathSave);
  const addLairAction = useStore((s) => s.addLairAction);
  const addCondition = useStore((s) => s.addCondition);
  const removeCondition = useStore((s) => s.removeCondition);
  const undoLast = useStore((s) => s.undoLast);
  const updateSettings = useStore((s) => s.updateSettings);
  const pushToast = useStore((s) => s.pushToast);
  const pushLog = useStore((s) => s.pushLog);
  // Only the count: subscribing to the log itself re-rendered the tape on
  // every narrated line. Export reads the full log when it is asked for.
  const logCount = useStore((s) => s.log.length);

  const adapter = getSystemAdapter(campaign?.system ?? 'dnd5e');
  const form = adapter.statBlockForm;
  const sharedScreen = settings.sharedScreen;
  const partyCount = campaign?.party.length ?? 0;
  const arrivals = useMemo(
    () =>
      combat.started ? arrivalsAwaitingInitiative(combat.combatants) : [],
    [combat.started, combat.combatants],
  );

  const [arrivalsOpen, setArrivalsOpen] = useState(false);
  /*
   * Armed for the whole tracker, not the row it was clicked on: a subdual
   * fight stays subdual without re-arming per blow. Deliberately not
   * persisted — a mode you forgot is on should not survive a reload.
   */
  const [nonLethal, setNonLethal] = useState(false);
  const rawSelectedIds = useCombatSelection((s) => s.selectedIds);
  const setStoreSelectedIds = useCombatSelection((s) => s.setSelectedIds);
  const toggleSelected = useCombatSelection((s) => s.toggleSelected);
  const clearSelection = useCombatSelection((s) => s.clearSelection);
  const [focusIndex, setFocusIndex] = useState(0);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkDmg, setBulkDmg] = useState('');
  const [damageType, setDamageType] = useState('');
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [statBlockId, setStatBlockId] = useState<string | null>(null);
  const [activeRoll, setActiveRoll] = useState<ActionRollSummary | null>(null);
  const [flashes, setFlashes] = useState<
    Map<string, { type?: string; label?: string; n: number }>
  >(() => new Map());
  const [pulseTurn, setPulseTurn] = useState(false);
  const [conditionForId, setConditionForId] = useState<string | null>(null);
  /** Pending clear / end that needs a loot decision first. */
  const [lootExit, setLootExit] = useState<
    'end-fight' | 'clear' | 'end-session' | null
  >(null);
  /** Remember DM Hide-HP preference while shared screen forces it on. */
  const hideHpBeforeShared = useRef(settings.hideHpByDefault);
  const damageRefs = useRef<Map<string, HTMLInputElement>>(new Map());
  const bulkDmgRef = useRef<HTMLInputElement>(null);
  const selectAnchorRef = useRef(0);
  const listRef = useRef<HTMLDivElement>(null);
  const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const moreRef = useRef<HTMLDivElement>(null);
  const prevTurnIndex = useRef(combat.turnIndex);

  const {
    drag,
    begin: beginDrag,
    move: moveDrag,
    drop: dropDrag,
    cancel: cancelDrag,
    rowStyle,
  } = useRowDrag((from, to) => {
    const moving = combat.combatants[from];
    if (moving) moveCombatant(moving.id, to);
  });

  const runCombatExit = (action: 'end-fight' | 'clear' | 'end-session') => {
    if (action === 'end-fight') endCombat();
    else if (action === 'clear') clearEncounter();
    else endSession();
  };

  const requestCombatExit = (action: 'end-fight' | 'clear' | 'end-session') => {
    if (pendingLoot(combat.loot).length > 0) {
      setLootExit(action);
      return;
    }
    runCombatExit(action);
  };

  const toggleShared = () => {
    const next = !settings.sharedScreen;
    if (next) {
      hideHpBeforeShared.current = settings.hideHpByDefault;
      updateSettings({ sharedScreen: true, hideHpByDefault: true });
    } else {
      updateSettings({
        sharedScreen: false,
        hideHpByDefault: hideHpBeforeShared.current,
      });
    }
  };

  const activeCombatant = combat.started
    ? combat.combatants[combat.turnIndex]
    : undefined;
  const activeId = activeCombatant?.id;
  // Prune selection against live combatants during render — avoids cascading setState-in-effect.
  const selectedIds = useMemo(() => {
    const live = new Set(combat.combatants.map((c) => c.id));
    const filtered = new Set<string>();
    for (const id of rawSelectedIds) {
      if (live.has(id)) filtered.add(id);
    }
    return filtered;
  }, [combat.combatants, rawSelectedIds]);
  const selectedCombatants = useMemo(
    () => combat.combatants.filter((c) => selectedIds.has(c.id)),
    [combat.combatants, selectedIds],
  );
  const clampedFocusIndex =
    combat.combatants.length === 0
      ? 0
      : Math.min(focusIndex, combat.combatants.length - 1);
  const focusedId = combat.combatants[clampedFocusIndex]?.id ?? activeId;
  const hudSummary = useMemo(
    () =>
      computeCombatHudSummary({
        combatants: combat.combatants,
        party: campaign?.party ?? [],
        system: campaign?.system ?? 'dnd5e',
      }),
    [combat.combatants, campaign?.party, campaign?.system],
  );

  useEffect(() => {
    if (prevTurnIndex.current !== combat.turnIndex) {
      prevTurnIndex.current = combat.turnIndex;
      setPulseTurn(true);
      const id = combat.combatants[combat.turnIndex]?.id;
      if (id) {
        rowRefs.current
          .get(id)
          ?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
      }
      const t = window.setTimeout(() => setPulseTurn(false), 500);
      return () => window.clearTimeout(t);
    }
  }, [combat.turnIndex, combat.combatants]);

  useEffect(() => {
    if (!moreOpen) return;
    const onDoc = (e: MouseEvent) => {
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) {
        setMoreOpen(false);
      }
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [moreOpen]);

  const flashSeq = useRef(0);
  /*
   * Mount the effect layer for exactly as long as its own animation runs.
   * This used to be a flat 560ms regardless of motion, which quietly truncated
   * every effect longer than that — the unmount deleted the element mid-play,
   * so a heal's slow drift and a death's fade never reached their last frames.
   * The small tail past the spec is there so the final frame is on screen
   * before the node goes away.
   */
  const pulseRow = useCallback(
    (
      id: string,
      type?: string,
      label?: string,
      holdMs = hitEffect(type).durationMs + 80,
    ) => {
      const n = ++flashSeq.current;
      setFlashes((prev) => {
        const next = new Map(prev);
        next.set(id, { type, label, n });
        return next;
      });
      window.setTimeout(() => {
        setFlashes((cur) => {
          if (cur.get(id)?.n !== n) return cur;
          const copy = new Map(cur);
          copy.delete(id);
          return copy;
        });
      }, holdMs);
    },
    [],
  );

  /*
   * Announce the moment a combatant crosses to 0, separately from whatever hit
   * did it. Driven off observed HP rather than from inside the damage handlers
   * because there are many routes to zero — a typed field, an AoE, an action
   * chip, a bulk save, a death save, an undo — and every one of them should
   * produce the same beat.
   */
  const prevHp = useRef<Map<string, number>>(new Map());
  useEffect(() => {
    const seen = new Map<string, number>();
    for (const c of combat.combatants) {
      seen.set(c.id, c.hp);
      const before = prevHp.current.get(c.id);
      // Only on the crossing, and never on first sight of a row (a corpse
      // loaded from a saved fight should not re-announce its own death).
      if (before == null || before <= 0 || c.hp > 0) continue;
      if (c.kind === 'lair') continue;
      if (c.kind === 'pc') {
        pulseRow(c.id, 'downed');
        pushLog(`${c.name} is down — death saves begin`, 'damage');
      } else {
        pulseRow(c.id, 'slain');
        pushLog(`${c.name} is down`, 'system');
      }
    }
    prevHp.current = seen;
  }, [combat.combatants, pulseRow, pushLog]);

  useEffect(() => {
    return subscribeCombatFlash(({ id, type, label }) => {
      pulseRow(id, type, label);
    });
  }, [pulseRow]);

  const flashDamage = (id: string, n: number, type?: string) => {
    applyDamage(id, n, { ...(type ? { type } : {}), nonLethal });
    const tag = type ? `−${n} ${type}` : `−${n}`;
    pulseRow(id, type, tag);
  };

  const flashHeal = (id: string, n: number) => {
    applyHealing(id, n);
    pulseRow(id, 'heal', `+${n}`);
  };

  const flashTemp = (id: string, nextTemp: number) => {
    setTempHp(id, nextTemp);
    if (nextTemp > 0) pulseRow(id, 'temp', `+${nextTemp} TMP`);
  };

  const applyHpToIds = (ids: string[], raw: string, heal: boolean) => {
    const parsed = resolveHpField(raw);
    if (!parsed || ids.length === 0) return false;
    const kind =
      parsed.kind === 'temp'
        ? 'temp'
        : heal || parsed.kind === 'heal'
          ? 'heal'
          : 'damage';
    const type = parsed.type || damageType || undefined;
    for (const id of ids) {
      if (kind === 'temp') {
        const current =
          combat.combatants.find((c) => c.id === id)?.tempHp ?? 0;
        flashTemp(id, applyTempHp(current, parsed.amount, parsed.tempOp ?? 'set'));
      } else if (kind === 'heal') flashHeal(id, parsed.amount);
      else flashDamage(id, parsed.amount, type);
    }
    if (parsed.detail) pushToast(parsed.detail);
    return true;
  };

  const runActionRoll = useCallback(
    (
      actorId: string,
      entry: Entry,
      mode: AdvantageMode = 'flat',
      cost?: ActionCost,
    ) => {
      const actor = combat.combatants.find((c) => c.id === actorId);
      if (!actor) return;

      if (cost && form.showPf2eBlock) {
        if (cost === 'reaction') {
          updateCombatant(actorId, { reactionUsed: true });
        } else if (cost !== 'free') {
          updateCombatant(actorId, {
            actionsRemaining: spendActionsRemaining(
              actor.actionsRemaining,
              cost,
            ),
          });
        }
      }

      const actions = actor.statBlock?.actions ?? [];
      const rolled = rollCombatAction({
        id: newId(),
        actorId,
        actorName: actor.name,
        entry,
        actions,
        mode,
      });

      if (!rolled.hasRoll) {
        pushLog(`${actor.name} uses ${formatActionReference(entry)}`, 'info');
        return;
      }

      setActiveRoll(rolled);
      if (rolled.routineLabel) {
        pushLog(
          `${actor.name} uses ${entry.name} (${rolled.routineLabel})`,
          'info',
        );
        for (const swing of rolled.swings) {
          pushLog(`↳ ${formatSwingLogLine(swing)}`, 'info');
        }
      } else if (rolled.swings[0]) {
        pushLog(
          `${actor.name} · ${formatSwingLogLine(rolled.swings[0])}`,
          'info',
        );
      }
    },
    [combat.combatants, form.showPf2eBlock, updateCombatant, pushLog],
  );

  const applyCombatAction = useCallback(
    (actorId: string, entry: Entry, cost: ActionCost) => {
      runActionRoll(actorId, entry, 'flat', cost);
    },
    [runActionRoll],
  );

  const applyRolledDamage = (
    targetIds: string[],
    parts: { amount: number; type?: string }[],
    half: boolean,
  ) => {
    if (targetIds.length === 0 || parts.length === 0) return;
    let totalApplied = 0;
    for (const id of targetIds) {
      for (const part of parts) {
        const amt = half ? Math.floor(part.amount / 2) : part.amount;
        if (amt <= 0) continue;
        flashDamage(id, amt, part.type);
        totalApplied += amt;
      }
    }
    if (totalApplied > 0) {
      const label =
        targetIds.length === 1
          ? combat.combatants.find((c) => c.id === targetIds[0])?.name ?? 'target'
          : `${targetIds.length} targets`;
      const perTarget = parts.reduce(
        (sum, p) => sum + (half ? Math.floor(p.amount / 2) : p.amount),
        0,
      );
      pushToast(`Applied ${perTarget}${half ? ' (half)' : ''} damage to ${label}`);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // A key sent to window or document has no element to inspect.
      const el = e.target instanceof HTMLElement ? e.target : null;
      const tag = el?.tagName;
      const typing =
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        el?.isContentEditable;
      /*
       * A focused control owns its own keys. Without this, Space on a focused
       * button advanced the turn instead of pressing it (preventDefault here
       * suppresses the button's activation), and d / h / s / j / k were stolen
       * the same way — so the app was unusable from the keyboard despite
       * shipping focus rings for exactly that.
       */
      const onControl =
        tag === 'BUTTON' ||
        tag === 'A' ||
        tag === 'SUMMARY' ||
        el?.getAttribute('role') === 'menuitem' ||
        el?.getAttribute('role') === 'tab' ||
        el?.getAttribute('role') === 'checkbox';

      if (e.key === 'Escape') {
        setBulkOpen(false);
        setStatBlockId(null);
        setActiveRoll(null);
        setLibraryOpen(false);
        setMoreOpen(false);
        setHelpOpen(false);
        return;
      }

      if (typing) return;

      /*
       * Any open modal dialog owns the keyboard. The non-blocking Monster
       * Manual side sheet intentionally lets Space/j/k keep working so the DM
       * can run turns while reading a stat block.
       */
      if (
        initiativePromptOpen ||
        arrivalsOpen ||
        helpOpen ||
        lootExit ||
        libraryOpen ||
        bulkOpen ||
        document.querySelector('[role="dialog"], [aria-modal="true"]')
      ) {
        return;
      }

      // Ctrl+Z is not a control's own key, so undo stays live everywhere.
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        undoLast();
        return;
      }

      /*
       * The keyboard route to the same reorder as the grip. Alt-modified so it
       * cannot be confused with anything a focused control wants, and handled
       * above the control guard so it works wherever focus happens to be.
       */
      if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && !sharedScreen) {
        e.preventDefault();
        if (!focusedId) return;
        const at = combat.combatants.findIndex((c) => c.id === focusedId);
        if (at < 0) return;
        const to = e.key === 'ArrowUp' ? at - 1 : at + 1;
        if (to < 0 || to >= combat.combatants.length) return;
        moveCombatant(focusedId, to);
        setFocusIndex(to);
        return;
      }

      if (onControl) return;

      // Bare-key shortcuts only: Ctrl+K, Ctrl+S, Ctrl+D and friends belong to
      // the palette and the browser, not to j/k/s/d on the tape.
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      if (e.key === '?' || (e.shiftKey && e.key === '/')) {
        e.preventDefault();
        setHelpOpen((v) => !v);
        return;
      }

      if (e.key === ' ' || e.key === 'ArrowRight') {
        e.preventDefault();
        nextTurn();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        prevTurn();
      } else if (e.key.toLowerCase() === 'j') {
        e.preventDefault();
        setFocusIndex((i) =>
          combat.combatants.length === 0
            ? 0
            : Math.min(combat.combatants.length - 1, i + 1),
        );
      } else if (e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setFocusIndex((i) => Math.max(0, i - 1));
      } else if (
        (e.key.toLowerCase() === 'i' || e.key === 'Enter') &&
        focusedId &&
        !sharedScreen
      ) {
        e.preventDefault();
        setStatBlockId((cur) => (cur === focusedId ? null : focusedId));
      } else if (
        (e.key.toLowerCase() === 'd' || e.key.toLowerCase() === 'h') &&
        !sharedScreen
      ) {
        e.preventDefault();
        if (selectedIds.size > 0) bulkDmgRef.current?.focus();
        else if (focusedId) damageRefs.current.get(focusedId)?.focus();
      } else if (e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (selectedIds.size > 0) setBulkOpen(true);
      } else if (e.key === '/') {
        e.preventDefault();
        onOpenBestiary?.();
        onFocusSearch?.();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    focusedId,
    nextTurn,
    prevTurn,
    undoLast,
    selectedIds.size,
    onFocusSearch,
    onOpenBestiary,
    combat.combatants,
    moveCombatant,
    sharedScreen,
    pushToast,
    initiativePromptOpen,
    arrivalsOpen,
    helpOpen,
    lootExit,
    libraryOpen,
    bulkOpen,
  ]);

  const promptCondition = (id: string) => {
    setConditionForId(id);
  };

  const helpDialog = useDialog({ active: helpOpen, onClose: () => setHelpOpen(false) });

  const gripProps = (index: number) => ({
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      // Left button / touch / pen only: a right-click is not a grab.
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      const rows = combat.combatants
        .map((row) => rowRefs.current.get(row.id))
        .filter((el): el is HTMLDivElement => Boolean(el));
      beginDrag(e, index, rows, listRef.current);
    },
    onPointerMove: moveDrag,
    onPointerUp: dropDrag,
    onPointerCancel: cancelDrag,
  });

  const exportLog = () => {
    const md = sessionLogToMarkdown(useStore.getState().log, {
      campaignName: campaign?.name,
      sessionNumber: campaign?.sessionNumber,
    });
    downloadText(
      `${campaign?.name ?? 'session'}-s${campaign?.sessionNumber ?? 1}.md`,
      md,
      'text/markdown',
    );
  };

  const identityHues = useMemo(
    () => assignIdentityHues(combat.combatants),
    [combat.combatants],
  );

  const statBlockIndex = statBlockId
    ? combat.combatants.findIndex((c) => c.id === statBlockId)
    : -1;
  const statBlockTarget =
    statBlockIndex >= 0 ? combat.combatants[statBlockIndex] : undefined;
  const cycleStatBlock = (delta: -1 | 1) => {
    if (combat.combatants.length <= 1 || statBlockIndex < 0) return;
    const nextIdx =
      (statBlockIndex + delta + combat.combatants.length) %
      combat.combatants.length;
    setStatBlockId(combat.combatants[nextIdx]?.id ?? null);
  };
  const canStart =
    hasCampaign && (combat.combatants.length > 0 || partyCount > 0);
  const canClearCanvas =
    hasCampaign &&
    (combat.started ||
      combat.loot.length > 0 ||
      combat.combatants.some((c) => !c.sourcePartyMemberId));

  const emptyHint =
    'Add player characters under Party to track HP between encounters, or press / to add creatures from the Bestiary.';

  return (
    <main className="stage-canopy flex min-h-0 min-w-0 flex-col">
      <div className="workspace-candlelight" aria-hidden>
        <span className="workspace-candle-ambient" />
        <span className="workspace-candle-spill workspace-candle-spill-l" />
        <span className="workspace-candle-spill workspace-candle-spill-r" />
        <span className="workspace-candle-core workspace-candle-core-l" />
        <span className="workspace-candle-core workspace-candle-core-r" />
        <span className="workspace-candle-hearth" />
        <span className="workspace-ember workspace-ember-1" />
        <span className="workspace-ember workspace-ember-2" />
        <span className="workspace-ember workspace-ember-3" />
        <span className="workspace-ember workspace-ember-4" />
        <span className="workspace-ember workspace-ember-5" />
        <span className="workspace-ember workspace-ember-6" />
        <span className="workspace-ember workspace-ember-7" />
        <span className="workspace-ember workspace-ember-8" />
      </div>
      <div className="combat-hud-bar relative z-[2] flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border/85 px-3 py-2.5 sm:px-4">
        <div className="flex min-w-0 items-center gap-3">
          <div
            className="round-crest font-mono-stats text-xl font-bold leading-none tabular-nums text-text"
            title={`Round ${combat.round}`}
          >
            <span className="mr-0.5 text-xs font-semibold text-accent">R</span>
            {combat.round}
          </div>
          <div className="flex min-w-0 flex-col leading-tight">
            <div className="flex items-center gap-1.5 text-xs">
              {activeCombatant ? (
                <>
                  <span className="truncate font-semibold text-text">
                    {activeCombatant.name}
                  </span>
                  <span className="shrink-0 text-muted">to act</span>
                </>
              ) : (
                <span
                  className={`font-semibold ${
                    combat.started ? 'text-heal' : 'text-muted'
                  }`}
                >
                  {combat.started ? 'In combat' : 'Ready'}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] tabular-nums text-muted">
              <span>
                {combat.combatants.length}{' '}
                {combat.combatants.length === 1 ? 'combatant' : 'combatants'}
              </span>
              {!sharedScreen && (hudSummary.totalPcs > 0 || hudSummary.totalEnemies > 0) && (
                <>
                  <span aria-hidden>·</span>
                  {hudSummary.totalPcs > 0 && (
                    <span
                      className={
                        hudSummary.downedPcs > 0
                          ? 'font-mono-stats font-semibold text-amber'
                          : 'font-mono-stats text-heal'
                      }
                      title={
                        hudSummary.downedPcs > 0
                          ? `${hudSummary.standingPcs} of ${hudSummary.totalPcs} party members standing (${hudSummary.downedPcs} down)`
                          : `All ${hudSummary.totalPcs} party members standing`
                      }
                    >
                      PC {hudSummary.standingPcs}/{hudSummary.totalPcs}
                    </span>
                  )}
                  {hudSummary.totalEnemies > 0 && (
                    <span
                      className="font-mono-stats text-damage"
                      title={`${hudSummary.livingEnemies} of ${hudSummary.totalEnemies} enemies still standing`}
                    >
                      Foes {hudSummary.livingEnemies}/{hudSummary.totalEnemies}
                    </span>
                  )}
                  {hudSummary.initialDifficulty && (
                    <span
                      className={`rounded border px-1.5 py-0 font-mono-stats text-[10px] font-semibold capitalize leading-4 ${threatBadgeTone(
                        (
                          hudSummary.remainingDifficulty ??
                          hudSummary.initialDifficulty
                        ).tier,
                      )}`}
                      title={
                        hudSummary.remainingDifficulty &&
                        hudSummary.livingEnemies < hudSummary.totalEnemies
                          ? `Remaining threat: ${hudSummary.remainingDifficulty.tier} (${hudSummary.remainingDifficulty.adjustedXp} XP) · Initial fight: ${hudSummary.initialDifficulty.tier} (${hudSummary.initialDifficulty.adjustedXp} XP)`
                          : `Encounter threat: ${hudSummary.initialDifficulty.tier} (${hudSummary.initialDifficulty.adjustedXp} adj. XP / ${hudSummary.initialDifficulty.rawXp} raw XP)`
                      }
                    >
                      {
                        (
                          hudSummary.remainingDifficulty ??
                          hudSummary.initialDifficulty
                        ).tier
                      }
                    </span>
                  )}
                </>
              )}
              {form.showPf2eBlock && activeCombatant && (
                <>
                  <span aria-hidden>·</span>
                  <span className="font-mono-stats">
                    ▸{activeCombatant.actionsRemaining ?? 3} MAP{' '}
                    {activeCombatant.mapPenalty ?? 0}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          {!sharedScreen && (
            <button
              type="button"
              disabled={!hasCampaign}
              className="btn btn-ghost btn-sm"
              onClick={() => setLibraryOpen(true)}
              title="Build enemy packs and run them with your party"
            >
              <BookMarked size={14} aria-hidden />
              <span className="hidden lg:inline">Encounters</span>
            </button>
          )}
          <button
            type="button"
            className={`btn btn-ghost btn-sm ${sharedScreen ? 'btn-on' : ''}`}
            onClick={toggleShared}
            title="Hide side panels, enlarge names, band HP for the table"
          >
            <Monitor size={14} aria-hidden />
            <span className="hidden xl:inline">Shared screen</span>
          </button>

          {!sharedScreen && (
            <div className="relative" ref={moreRef}>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                aria-expanded={moreOpen}
                aria-haspopup="menu"
                onClick={() => setMoreOpen((v) => !v)}
              >
                <span>More</span>
                <ChevronDown size={13} aria-hidden />
              </button>
              {moreOpen && (
                <div
                  role="menu"
                  className="card menu-pop-in absolute right-0 z-40 mt-1.5 min-w-[12.5rem] border-border-strong py-1 shadow-2xl"
                >
                  <button
                    type="button"
                    role="menuitem"
                    disabled={logCount === 0}
                    className="btn btn-ghost w-full justify-start rounded-none px-3 py-1.5 text-xs"
                    onClick={() => {
                      exportLog();
                      setMoreOpen(false);
                    }}
                  >
                    <Download size={13} className="text-muted" aria-hidden />
                    Export log
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    disabled={!hasCampaign}
                    className="btn btn-ghost w-full justify-start rounded-none px-3 py-1.5 text-xs"
                    onClick={() => {
                      addLairAction();
                      setMoreOpen(false);
                    }}
                  >
                    <Sparkles size={13} className="text-accent" aria-hidden />
                    Add lair action
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    disabled={selectedIds.size === 0}
                    className="btn btn-ghost w-full justify-start rounded-none px-3 py-1.5 text-xs"
                    onClick={() => {
                      setBulkOpen(true);
                      setMoreOpen(false);
                    }}
                  >
                    <ShieldAlert size={13} className="text-muted" aria-hidden />
                    Bulk saving throw
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    disabled={!hasCampaign || !combat.started}
                    className="btn btn-ghost w-full justify-start rounded-none px-3 py-1.5 text-xs"
                    onClick={() => {
                      sortByInitiative();
                      setMoreOpen(false);
                    }}
                  >
                    <ArrowDownWideNarrow size={13} className="text-muted" aria-hidden />
                    Sort by initiative
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="btn btn-ghost w-full justify-start rounded-none px-3 py-1.5 text-xs"
                    onClick={() => {
                      loadTestFight();
                      pushToast('Loaded test fight — Ambush at Blackthorn Ford');
                      setMoreOpen(false);
                    }}
                  >
                    <Swords size={13} className="text-accent" aria-hidden />
                    Load test fight
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="btn btn-ghost w-full justify-start rounded-none px-3 py-1.5 text-xs"
                    onClick={() => {
                      setHelpOpen(true);
                      setMoreOpen(false);
                    }}
                  >
                    <Keyboard size={13} className="text-muted" aria-hidden />
                    Shortcuts (?)
                  </button>
                  <div className="my-1 h-px bg-border/70" role="separator" />
                  <button
                    type="button"
                    role="menuitem"
                    disabled={!hasCampaign || !combat.started}
                    className="btn btn-ghost w-full justify-start rounded-none px-3 py-1.5 text-xs text-damage"
                    title="Stop the round clock. Party stays; enemies leave."
                    onClick={() => {
                      requestCombatExit('end-fight');
                      setMoreOpen(false);
                    }}
                  >
                    <Square size={12} aria-hidden />
                    End fight
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    disabled={!canClearCanvas}
                    className="btn btn-ghost w-full justify-start rounded-none px-3 py-1.5 text-xs"
                    title="Remove enemies, loot, and turn order. Party stays on the tracker."
                    onClick={() => {
                      requestCombatExit('clear');
                      setMoreOpen(false);
                    }}
                  >
                    <Eraser size={13} className="text-muted" aria-hidden />
                    Clear encounter
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    disabled={!hasCampaign}
                    className="btn btn-ghost w-full justify-start rounded-none px-3 py-1.5 text-xs"
                    onClick={() => {
                      requestCombatExit('end-session');
                      setMoreOpen(false);
                    }}
                  >
                    <LogOut size={13} className="text-muted" aria-hidden />
                    End session
                  </button>
                </div>
              )}
            </div>
          )}

          <span className="mx-0.5 h-5 w-px bg-border" aria-hidden />

          <button
            type="button"
            disabled={!hasCampaign}
            className="btn btn-ghost btn-sm"
            onClick={prevTurn}
            title="Previous turn (←)"
          >
            <ChevronLeft size={14} aria-hidden />
            <span>Back</span>
          </button>
          {combat.started ? (
            <button
              type="button"
              disabled={!hasCampaign}
              className="btn btn-primary btn-turn"
              onClick={nextTurn}
              title="Next turn (Space)"
            >
              <span>Next turn</span>
              <SkipForward size={14} aria-hidden />
              <kbd className="btn-turn-key" aria-hidden>
                Space
              </kbd>
            </button>
          ) : (
            <button
              type="button"
              disabled={!canStart}
              className="btn btn-primary btn-turn"
              onClick={openInitiativePrompt}
              title={
                partyCount > 0
                  ? 'Pulls in any missing party members, then asks for initiative'
                  : 'Enter initiative, then start combat'
              }
            >
              <Play size={13} fill="currentColor" aria-hidden />
              <span className="sm:hidden">Start</span>
              <span className="hidden sm:inline">Start combat</span>
            </button>
          )}
        </div>
      </div>

      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      {!sharedScreen && <ConcentrationBanner />}

      {!sharedScreen && nonLethal && (
        <div className="mx-3 mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-amber/45 bg-amber/10 px-3 py-1.5 text-xs">
          <span className="text-amber">
            Non-lethal is armed — damage knocks out instead of killing
          </span>
          <button
            type="button"
            className="btn btn-sm ml-auto"
            onClick={() => setNonLethal(false)}
          >
            Back to lethal
          </button>
        </div>
      )}

      {!sharedScreen && combat.started && arrivals.length > 0 && (
        <div className="mx-3 mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-accent/45 bg-accent/10 px-3 py-1.5 text-xs">
          <span className="text-accent">
            {arrivals.length === 1
              ? `${arrivals[0]!.name} has no initiative yet`
              : `${arrivals.length} arrivals have no initiative yet`}
          </span>
          <button
            type="button"
            className="btn btn-sm btn-accent ml-auto"
            onClick={() => setArrivalsOpen(true)}
          >
            Roll them in
          </button>
        </div>
      )}

      <CombatLootPanel sharedScreen={sharedScreen} />

      <div ref={listRef} className="relative z-[1] min-h-0 flex-1 overflow-auto">
        {combat.combatants.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-3.5 p-8 text-center">
            <BloomCluster size={120} />
            <div className="font-display text-lg font-semibold text-text">
              No encounter active
            </div>
            <p className="max-w-sm text-xs leading-relaxed text-muted">{emptyHint}</p>
            <div className="mt-1 flex flex-wrap justify-center gap-2">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  loadTestFight();
                  pushToast('Loaded test fight — Ambush at Blackthorn Ford');
                }}
              >
                <Swords size={14} aria-hidden />
                Load test fight
              </button>
              <button
                type="button"
                className="btn btn-accent"
                onClick={() => {
                  onOpenBestiary?.();
                  onFocusSearch?.();
                }}
              >
                <Plus size={14} aria-hidden />
                Add creatures
              </button>
              <button
                type="button"
                className="btn"
                disabled={!hasCampaign}
                onClick={() => setLibraryOpen(true)}
              >
                <BookMarked size={14} aria-hidden />
                Encounter Library
              </button>
            </div>
          </div>
        ) : (
          <div
            className="combat-list flex flex-col p-2.5 sm:p-3.5"
            data-row-scale={combatRowScale(combat.combatants.length)}
          >
            {combat.combatants.map((c, index) => (
            <div
              key={c.id}
              ref={(el) => {
                if (el) rowRefs.current.set(c.id, el);
                else rowRefs.current.delete(c.id);
              }}
              className={`row-slot ${
                drag.from === index ? 'row-slot-carried' : ''
              }`}
              style={rowStyle(index)}
            >
              <CombatantRow
                combatant={c}
                reorderable={!sharedScreen && combat.combatants.length > 1}
                dragging={drag.from === index}
                gripProps={gripProps(index)}
                hue={hueHex(identityHues.get(c.id))}
                portrait={resolveCombatantPortrait(c, campaign)}
                active={combat.started && index === combat.turnIndex}
                selected={selectedIds.has(c.id)}
                focused={clampedFocusIndex === index}
                form={form}
                hideHp={
                  settings.hideHpByDefault || settings.sharedScreen || c.hidden
                }
                showInitiative={combat.started}
                combatStarted={combat.started}
                sharedScreen={sharedScreen}
                flash={flashes.get(c.id)}
                turnPulse={pulseTurn}
                damageInputRef={(el) => {
                  if (el) damageRefs.current.set(c.id, el);
                  else damageRefs.current.delete(c.id);
                }}
                damageType={damageType}
                onDamageTypeChange={setDamageType}
                onSelect={(e) => {
                  if (e.shiftKey) {
                    const from = Math.min(selectAnchorRef.current, index);
                    const to = Math.max(selectAnchorRef.current, index);
                    setStoreSelectedIds(
                      combat.combatants.slice(from, to + 1).map((row) => row.id),
                    );
                    setFocusIndex(index);
                    return;
                  }
                  if (e.ctrlKey || e.metaKey) {
                    toggleSelected(c.id);
                    setFocusIndex(index);
                    selectAnchorRef.current = index;
                    return;
                  }
                  setFocusIndex(index);
                  selectAnchorRef.current = index;
                }}
                onToggleSelect={() => {
                  toggleSelected(c.id);
                  setFocusIndex(index);
                  selectAnchorRef.current = index;
                }}
                onUpdate={(patch) => updateCombatant(c.id, patch)}
                onDamage={(n, detail, type) => {
                  flashDamage(c.id, n, type);
                  if (detail) pushToast(detail);
                }}
                onHeal={(n) => flashHeal(c.id, n)}
                onTemp={(n) => flashTemp(c.id, n)}
                onOpenStatBlock={() => {
                  setStatBlockId((cur) => (cur === c.id ? null : c.id));
                }}
                onDeathSave={() => rollDeathSave(c.id)}
                onRevive={() => {
                  reviveCombatant(c.id);
                  pulseRow(c.id, 'revive', 'REVIVED');
                }}
                nonLethal={nonLethal}
                onNonLethalChange={setNonLethal}
                onAddCondition={() => promptCondition(c.id)}
                onRemoveCondition={(name) => removeCondition(c.id, name)}
                onUseAction={(entry, cost) => applyCombatAction(c.id, entry, cost)}
              />
            </div>
            ))}
          </div>
        )}
      </div>

      {activeRoll && !sharedScreen && (
        <ActionRollTray
          key={activeRoll.id}
          roll={activeRoll}
          combatants={combat.combatants}
          selectedIds={[...selectedIds]}
          onReroll={(mode) =>
            runActionRoll(activeRoll.actorId, activeRoll.entry, mode)
          }
          onApplyDamage={applyRolledDamage}
          onDismiss={() => setActiveRoll(null)}
        />
      )}

      {selectedIds.size > 0 && !sharedScreen && (
        <div className="flex flex-wrap items-center gap-2 border-t border-border bg-panel/90 px-4 py-2 text-xs">
          <span className="font-mono-stats font-semibold tabular-nums text-accent">
            {selectedIds.size} selected
          </span>
          <span className="h-4 w-px bg-border" aria-hidden />
          <input
            ref={bulkDmgRef}
            className="field-tape w-32 py-1 font-mono-stats text-xs tabular-nums"
            placeholder="dmg / +heal"
            value={bulkDmg}
            onChange={(e) => setBulkDmg(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                if (applyHpToIds([...selectedIds], bulkDmg, e.shiftKey)) {
                  setBulkDmg('');
                }
              }
            }}
            aria-label="Damage or heal all selected"
            title="12 or -12 = damage (temp first). +12 or h12 = heal, capped at max HP. *5 = add temp. t8 = replace temp. Dice: 2d8+4. Type: 8d6 fire"
          />
          <DamageTypeSelect value={damageType} onChange={setDamageType} />
          <button
            type="button"
            className="btn btn-sm btn-danger"
            disabled={!bulkDmg.trim()}
            onClick={() => {
              if (applyHpToIds([...selectedIds], bulkDmg, false)) setBulkDmg('');
            }}
          >
            <Flame size={12} aria-hidden />
            Damage
          </button>
          <button
            type="button"
            className="btn btn-sm btn-heal"
            disabled={!bulkDmg.trim()}
            onClick={() => {
              if (applyHpToIds([...selectedIds], bulkDmg, true)) setBulkDmg('');
            }}
          >
            <Heart size={12} aria-hidden />
            Heal
          </button>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={() => setBulkOpen(true)}
          >
            <ShieldAlert size={12} aria-hidden />
            Save
          </button>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={() => {
              const id =
                (focusedId && selectedIds.has(focusedId)
                  ? focusedId
                  : selectedCombatants[0]?.id) ?? combat.combatants[0]?.id;
              if (!id) return;
              setStatBlockId(id);
            }}
          >
            <FileText size={12} aria-hidden />
            Stats
          </button>
          <button
            type="button"
            className="btn btn-sm btn-danger"
            onClick={() => {
              const rows = [...selectedIds]
                .map((id) => combat.combatants.find((x) => x.id === id))
                .filter((c): c is NonNullable<typeof c> => Boolean(c));
              if (rows.length === 0) return;
              const benched = rows.filter((c) => c.sourcePartyMemberId);
              for (const c of benched) {
                setPartyMemberBenched(c.sourcePartyMemberId!, true, {
                  silent: true,
                });
              }
              for (const c of rows) {
                if (!c.sourcePartyMemberId) removeCombatant(c.id);
              }
              clearSelection();
              if (benched.length > 0) {
                pushToast(
                  benched.length === 1
                    ? `${benched[0]!.name} benched — sheet kept under Party`
                    : `${benched.length} characters benched — sheets kept under Party`,
                );
              }
            }}
          >
            <Trash2 size={12} aria-hidden />
            Remove
          </button>
          <button
            type="button"
            className="btn btn-sm btn-ghost ml-auto"
            onClick={clearSelection}
          >
            <X size={12} aria-hidden />
            Clear
          </button>
        </div>
      )}
        </div>

        {statBlockTarget && !sharedScreen && (
          <div className="absolute inset-0 z-30 flex justify-end md:static md:inset-auto md:z-auto">
            <MonsterManualDrawer
              key={statBlockTarget.id}
              combatant={statBlockTarget}
              system={campaign?.system ?? 'dnd5e'}
              form={form}
              canCycle={combat.combatants.length > 1}
              onPrev={() => cycleStatBlock(-1)}
              onNext={() => cycleStatBlock(1)}
              onClose={() => setStatBlockId(null)}
              onPatch={(patch) => updateCombatant(statBlockTarget.id, patch)}
              onUseAction={(entry, cost) =>
                applyCombatAction(statBlockTarget.id, entry, cost)
              }
            />
          </div>
        )}
      </div>

      {bulkOpen && selectedCombatants.length > 0 && (
        <BulkSaveDialog
          combatants={selectedCombatants}
          onClose={() => setBulkOpen(false)}
          onApply={(results) => {
            for (const r of results) {
              if (r.damage > 0) flashDamage(r.combatantId, r.damage);
            }
          }}
        />
      )}

      {helpOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Keyboard shortcuts"
          {...helpDialog}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setHelpOpen(false);
          }}
        >
          <div className="card w-full max-w-md p-4 shadow-2xl">
            <div className="mb-3 flex items-center justify-between border-b border-border/80 pb-2.5">
              <h2 className="font-display text-base font-semibold text-text">
                Keyboard shortcuts
              </h2>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                aria-label="Close"
                onClick={() => setHelpOpen(false)}
              >
                <X size={14} aria-hidden />
              </button>
            </div>
            <div className="max-h-[70vh] space-y-4 overflow-auto">
              <HpFieldLegend />
              <section>
                <h3 className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted">
                  Turn order
                </h3>
                <ul className="mb-4 space-y-1.5 text-sm">
                  <li className="flex justify-between gap-4">
                    <kbd className="chip shrink-0">Drag the grip</kbd>
                    <span className="text-right text-muted">
                      Hand-place a combatant. The initiative number only changes if
                      it would otherwise read out of order
                    </span>
                  </li>
                  <li className="flex justify-between gap-4">
                    <kbd className="chip shrink-0">Adding mid-fight</kbd>
                    <span className="text-right text-muted">
                      Slots in by initiative without re-sorting the rest. More ▾ →
                      Sort re-derives the whole order from the numbers
                    </span>
                  </li>
                  <li className="flex justify-between gap-4">
                    <kbd className="chip shrink-0">Click an action</kbd>
                    <span className="text-right text-muted">
                      Rolls attack &amp; damage (with crit detection &amp; Adv/Dis
                      re-roll) and opens the quick-apply tray
                    </span>
                  </li>
                </ul>
                <h3 className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted">
                  Keys
                </h3>
                <ul className="space-y-1.5 text-sm">
                  {SHORTCUTS.map((s) => (
                    <li key={s.keys} className="flex justify-between gap-4">
                      <kbd className="chip font-mono-stats shrink-0">{s.keys}</kbd>
                      <span className="text-muted">{s.action}</span>
                    </li>
                  ))}
                </ul>
              </section>
            </div>
          </div>
        </div>
      )}

      {libraryOpen && (
        <LazyOverlay>
          <EncounterLibrary onClose={() => setLibraryOpen(false)} />
        </LazyOverlay>
      )}

      {conditionForId && (
        <ConditionDialog
          conditionSet={adapter.conditionSet}
          onCancel={() => setConditionForId(null)}
          onSubmit={(name, rounds, value) => {
            const store = useStore.getState();
            // PF2e Dying and Wounded live on the combatant, not in the list,
            // so the row's steppers and the drop-to-0 rules see them.
            const key = name.toLowerCase();
            if (adapter.downedModel === 'dying-wounded' && (key === 'dying' || key === 'wounded')) {
              store.setDyingWounded(conditionForId, { [key]: value ?? 1 });
              setConditionForId(null);
              return;
            }
            const combatState = store.getActiveCombat();
            const endsOnRound =
              rounds != null && rounds > 0
                ? combatState.round + rounds
                : undefined;
            addCondition(conditionForId, {
              name,
              ...(value != null ? { value } : {}),
              endsOnRound,
            });
            setConditionForId(null);
          }}
        />
      )}

      {initiativePromptOpen && (
        <InitiativePrompt
          combatants={combat.combatants}
          adapter={adapter}
          onClose={closeInitiativePrompt}
          onConfirm={(initiatives) => startCombat(initiatives)}
        />
      )}

      {arrivalsOpen && arrivals.length > 0 && (
        <InitiativePrompt
          combatants={arrivals}
          adapter={adapter}
          title="Joining the fight"
          intro="Only the new arrivals — everyone already in the round keeps the count they rolled, and the turn stays where it is."
          confirmLabel="Join the round"
          onClose={() => setArrivalsOpen(false)}
          onConfirm={(initiatives) => {
            seatArrivals(initiatives);
            setArrivalsOpen(false);
          }}
        />
      )}

      {lootExit && (
        <Modal
          title="Unawarded loot"
          onClose={() => setLootExit(null)}
          size="sm"
          footer={
            <>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={() => setLootExit(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  const action = lootExit;
                  setLootExit(null);
                  runCombatExit(action);
                }}
              >
                Discard loot &amp; continue
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  const action = lootExit;
                  awardAllLoot();
                  setLootExit(null);
                  runCombatExit(action);
                }}
              >
                Award all &amp; continue
              </button>
            </>
          }
        >
          <p className="mb-2 text-sm text-muted">
            Unawarded loot is only on this fight. Discarding clears it — it will
            not appear in Notes unless you award it first.
          </p>
          <ul className="space-y-1 text-xs text-text">
            {pendingLoot(combat.loot).map((l) => (
              <li key={l.id} className="rounded border border-border/70 px-2 py-1">
                {l.boss ? '★ ' : ''}
                {l.text}
              </li>
            ))}
          </ul>
        </Modal>
      )}
    </main>
  );
}
