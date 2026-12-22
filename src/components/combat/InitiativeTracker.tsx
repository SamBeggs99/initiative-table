import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
} from 'react';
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
import { entryDamageParts, formatDamageParts } from '../../lib/damage-types';
import { hitEffect } from '../../lib/hit-effects';
import {
  applyTempHp,
  combatantRole,
  duplicateCombatant,
  resolveHpField,
} from '../../lib/combat';
import { useInspect } from '../../lib/inspect';
import { resolveCombatantPortrait } from '../../lib/portrait';
import { spendActionsRemaining, type ActionCost } from '../../lib/pf2e-actions';
import { arrivalsAwaitingInitiative } from '../../lib/turn-order';
import {
  formatRoutine,
  multiattackRoutine,
  routineAttacks,
} from '../../lib/multiattack';
import type { Campaign, Combatant, Entry } from '../../types';
import { LazyOverlay } from '../ui/LazyOverlay';
import { BloomCluster } from '../ornament/Botanical';
import { BulkSaveDialog } from './BulkSaveDialog';
import { CombatantAdjust } from './CombatantAdjust';
import { CombatantInspect } from './CombatantInspect';
import { CombatantRow } from './CombatantRow';
import { HpFieldLegend } from './HpFieldLegend';
import { CombatLootPanel } from './CombatLootPanel';
import { ConcentrationBanner } from './ConcentrationBanner';
import { DamageTypeSelect } from './DamageTypeSelect';
import { InitiativePrompt } from './InitiativePrompt';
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


type RowFilter = 'all' | 'players' | 'creatures' | 'lair';

const FILTERS: { id: RowFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'players', label: 'Players' },
  { id: 'creatures', label: 'Creatures' },
  { id: 'lair', label: 'Lair' },
];

function passesFilter(c: Combatant, filter: RowFilter): boolean {
  if (filter === 'all') return true;
  const role = combatantRole(c);
  if (filter === 'players') return role === 'pc';
  if (filter === 'lair') return role === 'lair';
  return role === 'npc' || role === 'monster';
}

/** The line under the name on a combatant's turn. Only what the sheet states. */
function spotlightMeta(c: Combatant, campaign: Campaign | null): string {
  const member = campaign?.party.find((p) => p.id === c.sourcePartyMemberId);
  if (member) {
    return `${member.class || 'Adventurer'} · Level ${member.level} · Passive Perception ${member.passivePerception}`;
  }
  const block = c.statBlock;
  if (!block) return '';
  const speed = Object.entries(block.speed)
    .map(([k, v]) => (k === 'walk' ? `${v} ft.` : `${k} ${v} ft.`))
    .join(', ');
  return [`${block.size} ${block.type}`.trim(), speed && `Speed ${speed}`]
    .filter(Boolean)
    .join(' · ');
}

export function InitiativeTracker({
  onFocusSearch,
  onOpenBestiary,
  cockpit = false,
  inspector,
}: {
  onFocusSearch?: () => void;
  onOpenBestiary?: () => void;
  /** Desktop shell: the command bar owns round and turn, so this shows neither. */
  cockpit?: boolean;
  /** Present when the stat block has a pane beside the tracker, not a dialog. */
  inspector?: { onHide: () => void; handle: ReactNode };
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
  const addCombatant = useStore((s) => s.addCombatant);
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
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [focusIndex, setFocusIndex] = useState(0);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkDmg, setBulkDmg] = useState('');
  const [damageType, setDamageType] = useState('');
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [statBlockId, setStatBlockId] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [adjusting, setAdjusting] = useState(false);
  const [flashes, setFlashes] = useState<Map<string, { type?: string; n: number }>>(
    () => new Map(),
  );
  const [pulseTurn, setPulseTurn] = useState(false);
  const [filterChoice, setFilter] = useState<RowFilter>('all');
  const [conditionForId, setConditionForId] = useState<string | null>(null);

  const docked = inspector != null;
  const inspectId = useInspect((s) => s.id);
  const inspectRequested = useInspect((s) => s.requested);
  const setInspected = useInspect((s) => s.setInspected);
  const clearInspectRequest = useInspect((s) => s.clearRequest);

  const openStats = useCallback(
    (id: string) => {
      if (docked) {
        setInspected(id);
        return;
      }
      setStatBlockId(id);
      setModalOpen(true);
    },
    [docked, setInspected],
  );

  // The dock asked for a sheet: the pane already follows, a dialog has to open.
  useEffect(() => {
    if (!inspectRequested) return;
    clearInspectRequest();
    if (inspectId) openStats(inspectId);
  }, [inspectRequested, inspectId, clearInspectRequest, openStats]);

  // Adjust is a per-visit mode, not a preference. Opening the next creature
  // should show its stat block, not the form left open on the last one.
  useEffect(() => {
    setAdjusting(false);
  }, [modalOpen, statBlockId, inspectId]);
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
  const [markerTop, setMarkerTop] = useState(0);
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

  // A new turn is a new question, so the pane goes back to following it.
  useEffect(() => {
    setInspected(null);
  }, [activeId, setInspected]);

  // A filter that no longer matches anyone (or a player-facing screen) lets go,
  // rather than leaving the DM looking at an empty tracker mid-fight.
  const filter: RowFilter =
    !cockpit ||
    sharedScreen ||
    !combat.combatants.some((c) => passesFilter(c, filterChoice))
      ? 'all'
      : filterChoice;
  const selectedCombatants = useMemo(
    () => combat.combatants.filter((c) => selectedIds.has(c.id)),
    [combat.combatants, selectedIds],
  );
  const focusedId = combat.combatants[focusIndex]?.id ?? activeId;
  const inspected =
    combat.combatants.find((c) => c.id === inspectId) ??
    activeCombatant ??
    combat.combatants[0];

  const updateMarker = useCallback(() => {
    if (!activeId || !listRef.current) {
      setMarkerTop(0);
      return;
    }
    const row = rowRefs.current.get(activeId);
    if (!row) return;
    const listBox = listRef.current.getBoundingClientRect();
    const rowBox = row.getBoundingClientRect();
    setMarkerTop(
      rowBox.top - listBox.top + listRef.current.scrollTop + rowBox.height / 2 - 6,
    );
  }, [activeId]);

  useEffect(() => {
    updateMarker();
  }, [updateMarker, combat.turnIndex, combat.combatants.length]);

  useEffect(() => {
    if (prevTurnIndex.current !== combat.turnIndex) {
      prevTurnIndex.current = combat.turnIndex;
      setPulseTurn(true);
      const id = combat.combatants[combat.turnIndex]?.id;
      if (id) {
        rowRefs.current.get(id)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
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
    (id: string, type?: string, holdMs = hitEffect(type).durationMs + 80) => {
      const n = ++flashSeq.current;
      setFlashes((prev) => {
        const next = new Map(prev);
        next.set(id, { type, n });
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

  const flashDamage = (id: string, n: number, type?: string) => {
    applyDamage(id, n, { ...(type ? { type } : {}), nonLethal });
    pulseRow(id, type);
  };

  const flashHeal = (id: string, n: number) => {
    applyHealing(id, n);
    pulseRow(id, 'heal');
  };

  const toggleSelected = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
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
        setTempHp(id, applyTempHp(current, parsed.amount, parsed.tempOp ?? 'set'));
      } else if (kind === 'heal') flashHeal(id, parsed.amount);
      else flashDamage(id, parsed.amount, type);
    }
    if (parsed.detail) pushToast(parsed.detail);
    return true;
  };

  useEffect(() => {
    const live = new Set(combat.combatants.map((c) => c.id));
    setSelectedIds((prev) => {
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (live.has(id)) next.add(id);
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [combat.combatants]);

  const applyCombatAction = useCallback(
    (actorId: string, entry: Entry, cost: ActionCost) => {
      const actor = combat.combatants.find((c) => c.id === actorId);
      if (!actor) return;

      if (form.showPf2eBlock) {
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

      /*
       * The chip spends the action and writes the line; it does not roll.
       *
       * The app used to roll to hit against each target's AC and apply the
       * damage it rolled. That is a fine trick and the wrong one for this
       * table: a DM who rolls their own dice wants the app to remember the
       * bookkeeping — whose turn, how many actions left, what the printed
       * damage was — and wants the outcome to be theirs. So the log carries
       * the attack bonus and the damage expression for reference, and the
       * number lands via the row's HP field.
       */
      const reference = (e: Entry) => {
        const offense =
          e.attackBonus != null
            ? ` ${e.attackBonus >= 0 ? '+' : ''}${e.attackBonus}`
            : '';
        const damageLine = formatDamageParts(entryDamageParts(e));
        return `${e.name}${offense}${damageLine ? ` — ${damageLine}` : ''}`;
      };

      /*
       * Multiattack writes out the routine it stands for.
       *
       * Same bargain as above, just repeated: the lines are reference, not
       * results. One click saves the DM reading the sentence and clicking
       * Beak then Claws themselves, and leaves them with every bonus and
       * damage expression in front of them, in the order the attacks are
       * made. A wording that names none of the creature's own actions gets
       * the plain line it has always had.
       */
      const actions = actor.statBlock?.actions ?? [];
      const routine = multiattackRoutine(entry, actions);
      if (routine) {
        pushLog(
          `${actor.name} uses ${entry.name} — ${formatRoutine(routine)}`,
          'info',
        );
        for (const swing of routineAttacks(routine, actions)) {
          pushLog(`↳ ${reference(swing)}`, 'info');
        }
        return;
      }

      pushLog(`${actor.name} uses ${reference(entry)}`, 'info');
    },
    [
      combat.combatants,
      form.showPf2eBlock,
      updateCombatant,
      pushLog,
    ],
  );

  // j / k walk the rows on screen, and the stat block pane walks with them.
  const stepFocus = useCallback((dir: 1 | -1) => {
    let i = focusIndex + dir;
    while (combat.combatants[i] && !passesFilter(combat.combatants[i]!, filter)) {
      i += dir;
    }
    const row = combat.combatants[i];
    if (!row) return;
    setFocusIndex(i);
    setInspected(row.id);
  }, [combat.combatants, focusIndex, filter, setInspected]);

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
        setModalOpen(false);
        setLibraryOpen(false);
        setMoreOpen(false);
        setHelpOpen(false);
        return;
      }

      if (typing) return;

      /*
       * Any open dialog owns the keyboard. The named flags cover this
       * component's own overlays; the DOM check catches everything else (the
       * stat block, campaign settings, shops, party and NPC sheets), so Space
       * can never advance the turn behind a dialog the DM is reading.
       */
      if (
        initiativePromptOpen ||
        arrivalsOpen ||
        helpOpen ||
        lootExit ||
        libraryOpen ||
        bulkOpen ||
        modalOpen ||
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
        stepFocus(1);
      } else if (e.key.toLowerCase() === 'k') {
        e.preventDefault();
        stepFocus(-1);
      } else if (
        (e.key.toLowerCase() === 'i' || e.key === 'Enter') &&
        focusedId &&
        !sharedScreen
      ) {
        e.preventDefault();
        openStats(focusedId);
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
    modalOpen,
    stepFocus,
    openStats,
  ]);

  const promptCondition = (id: string) => {
    setConditionForId(id);
  };

  const removeRows = (rows: Combatant[]) => {
    // PCs are benched, not deleted — their sheet stays under Party.
    const benched = rows.filter((c) => c.sourcePartyMemberId);
    for (const c of benched) {
      setPartyMemberBenched(c.sourcePartyMemberId!, true, { silent: true });
    }
    for (const c of rows) {
      if (!c.sourcePartyMemberId) removeCombatant(c.id);
    }
    if (benched.length > 0) {
      pushToast(
        benched.length === 1
          ? `${benched[0]!.name} benched — sheet kept under Party`
          : `${benched.length} characters benched — sheets kept under Party`,
      );
    }
  };

  const statDialog = useDialog({
    active: modalOpen,
    onClose: () => {
      setModalOpen(false);
      setStatBlockId(null);
    },
  });
  const helpDialog = useDialog({ active: helpOpen, onClose: () => setHelpOpen(false) });

  /**
   * Pointer props for one row's grip. The grip captures the pointer, so every
   * move and the release come back to it rather than to whatever the cursor
   * happens to be over — which is what lets the carried row travel the whole
   * list without the drag being dropped halfway.
   */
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

  // Keep keyboard focus on a real row after Sort / Remove reshuffles the tape.
  useEffect(() => {
    setFocusIndex((i) => {
      if (combat.combatants.length === 0) return 0;
      return Math.min(i, combat.combatants.length - 1);
    });
  }, [combat.combatants]);

  const statBlockTarget = combat.combatants.find((c) => c.id === statBlockId);
  const canStart =
    hasCampaign && (combat.combatants.length > 0 || partyCount > 0);
  const canClearCanvas =
    hasCampaign &&
    (combat.started ||
      combat.loot.length > 0 ||
      combat.combatants.some((c) => !c.sourcePartyMemberId));

  const emptyHint =
    'Add player characters under Players — they stay on this canvas so you can track HP between fights. Then press / to search creatures.';

  const sheetFor = (c: Combatant) =>
    adjusting && campaign ? (
              <CombatantAdjust
                combatant={c}
                system={campaign.system}
                onPatch={(patch) => updateCombatant(c.id, patch)}
              />
            ) : (
              <CombatantInspect
                combatant={c}
                form={form}
                liveActions={
                  c.statBlock
                    ? {
                        remaining: c.actionsRemaining ?? 3,
                        onUse: (entry, cost) =>
                          applyCombatAction(c.id, entry, cost),
                      }
                    : undefined
                }
              />
            );

  /*
    End fight sits at the far end of the bar from Next: easy to find when the
    party runs, hard to hit by accident while advancing turns.
  */
  const endFightButton = !sharedScreen && combat.started && (
          <button
            type="button"
            disabled={!hasCampaign}
            className="btn btn-sm btn-danger"
            onClick={() => requestCombatExit('end-fight')}
            title="Stop the round clock. Party stays; enemies leave."
          >
            End fight
          </button>
        );

  const tools = (
    <>
          {!sharedScreen && (
            <button
              type="button"
              disabled={!hasCampaign}
              className="btn btn-ghost"
              onClick={() => setLibraryOpen(true)}
              title="Build enemy packs and run them with your party"
            >
              Library
            </button>
          )}
          <button
            type="button"
            className={`btn btn-ghost ${sharedScreen ? 'btn-on' : ''}`}
            onClick={toggleShared}
            title="Hide side panels, enlarge names, band HP for the table"
          >
            <span className="sm:hidden">Shared</span>
            <span className="hidden sm:inline">Shared screen</span>
          </button>

          {!sharedScreen && (
            <div className="relative" ref={moreRef}>
              <button
                type="button"
                className="btn btn-ghost"
                aria-expanded={moreOpen}
                aria-haspopup="menu"
                onClick={() => setMoreOpen((v) => !v)}
              >
                More ▾
              </button>
              {moreOpen && (
                <div
                  role="menu"
                  className="card absolute right-0 z-40 mt-1 min-w-[11rem] p-1 shadow-2xl"
                >
                  <button
                    type="button"
                    role="menuitem"
                    disabled={logCount === 0}
                    className="btn btn-ghost w-full justify-start"
                    onClick={() => {
                      exportLog();
                      setMoreOpen(false);
                    }}
                  >
                    Export log
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    disabled={!hasCampaign}
                    className="btn btn-ghost w-full justify-start"
                    onClick={() => {
                      addLairAction();
                      setMoreOpen(false);
                    }}
                  >
                    + Lair
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    disabled={selectedIds.size === 0}
                    className="btn btn-ghost w-full justify-start"
                    onClick={() => {
                      setBulkOpen(true);
                      setMoreOpen(false);
                    }}
                  >
                    Bulk save
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    disabled={!hasCampaign || !combat.started}
                    className="btn btn-ghost w-full justify-start"
                    onClick={() => {
                      sortByInitiative();
                      setMoreOpen(false);
                    }}
                  >
                    Sort
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="btn btn-ghost w-full justify-start"
                    onClick={() => {
                      setHelpOpen(true);
                      setMoreOpen(false);
                    }}
                  >
                    Shortcuts (?)
                  </button>
                  {/*
                    The ways out of a fight live here, a deliberate reach away
                    from Next: the button pressed most often should never sit
                    one slip of the mouse from the ones that end things.
                  */}
                  <div className="my-1 h-px bg-border" role="separator" />
                  <button
                    type="button"
                    role="menuitem"
                    disabled={!hasCampaign || !combat.started}
                    className="btn btn-ghost w-full justify-start"
                    title="Stop the round clock. Party stays; enemies leave."
                    onClick={() => {
                      requestCombatExit('end-fight');
                      setMoreOpen(false);
                    }}
                  >
                    End fight
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    disabled={!canClearCanvas}
                    className="btn btn-ghost w-full justify-start"
                    title="Remove enemies, loot, and turn order. Party stays on the tracker."
                    onClick={() => {
                      requestCombatExit('clear');
                      setMoreOpen(false);
                    }}
                  >
                    Clear encounter
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    disabled={!hasCampaign}
                    className="btn btn-ghost w-full justify-start"
                    onClick={() => {
                      requestCombatExit('end-session');
                      setMoreOpen(false);
                    }}
                  >
                    End session
                  </button>
                </div>
              )}
            </div>
          )}
    </>
  );

  return (
    <>
    <main
      className={`stage-canopy stage-parchment flex min-h-0 min-w-0 flex-col ${
        cockpit ? 'ck-pane' : 'flex-1'
      }`}
    >
      {cockpit ? (
        <div className="ck-toolbar">
          <div className="ck-toolbar-row">
            <h2 className="ck-arena-title">
              Combat tracker · {combat.combatants.length}
              {form.showPf2eBlock && activeCombatant
                ? ` · ${activeCombatant.actionsRemaining ?? 3} actions, MAP ${activeCombatant.mapPenalty ?? 0}`
                : ''}
            </h2>
            <div className="flex flex-wrap items-center gap-1">
              {endFightButton}
              {tools}
            </div>
          </div>
          {!sharedScreen && (
            <div className="ck-toolbar-row">
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Show">
                {FILTERS.map((f) => {
                  const count = combat.combatants.filter((c) =>
                    passesFilter(c, f.id),
                  ).length;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      className="ck-pill"
                      aria-pressed={filter === f.id}
                      disabled={f.id !== 'all' && count === 0}
                      onClick={() => setFilter(f.id)}
                    >
                      {f.label} ({count})
                    </button>
                  );
                })}
              </div>
              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  className="btn"
                  disabled={selectedIds.size === 0}
                  title={
                    selectedIds.size === 0
                      ? 'Tick the combatants making the save first'
                      : `Roll a save for ${selectedIds.size} selected (s)`
                  }
                  onClick={() => setBulkOpen(true)}
                >
                  Bulk save
                </button>
                <button
                  type="button"
                  className="btn btn-accent"
                  disabled={!hasCampaign}
                  title="Search the bestiary (/)"
                  onClick={() => onFocusSearch?.()}
                >
                  + Add combatant
                </button>
              </div>
            </div>
          )}
        </div>
      ) : (
      <div className="header-vine flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-border bg-panel/60 px-2 py-2.5 sm:px-4">
        <div className="flex items-center gap-2.5">
          <div className="font-mono-stats text-2xl font-bold tabular-nums text-text">
            <span className="text-muted">R</span>
            {combat.round}
          </div>
          <div className="flex flex-col leading-tight">
            <span
              className={`text-xs font-semibold ${
                combat.started ? 'text-heal' : 'text-muted'
              }`}
            >
              {combat.started ? 'In combat' : 'Idle'}
            </span>
            <span className="text-[11px] text-muted">
              {combat.combatants.length} combatants
              {form.showPf2eBlock && activeCombatant
                ? ` · ▸${activeCombatant.actionsRemaining ?? 3} MAP ${activeCombatant.mapPenalty ?? 0}`
                : ''}
            </span>
          </div>
        </div>

        {activeCombatant && (
          <div className="chip max-w-[14rem] gap-1.5">
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" aria-hidden />
            <span className="truncate text-text">{activeCombatant.name}</span>
            <span className="shrink-0 text-muted">to act</span>
          </div>
        )}

        {/*
          End fight lives with the round status, at the far end of the header
          from Next: easy to find when the party runs, hard to hit by accident
          while advancing turns.
        */}
        {endFightButton}

        <div className="flex w-full flex-wrap items-center gap-1 sm:ml-auto sm:w-auto">
          {tools}

          <span className="mx-1 h-5 w-px bg-border" aria-hidden />

          <button
            type="button"
            disabled={!hasCampaign}
            className="btn btn-ghost"
            onClick={prevTurn}
            title="Previous turn (←)"
          >
            ‹ Back
          </button>
          {combat.started ? (
            <button
              type="button"
              disabled={!hasCampaign}
              className="btn btn-primary btn-turn"
              onClick={nextTurn}
              title="Next turn (Space)"
            >
              Next turn ›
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
              <span className="sm:hidden">Start</span>
              <span className="hidden sm:inline">Start combat</span>
            </button>
          )}

        </div>
      </div>
      )}

      {!sharedScreen && <ConcentrationBanner />}

      {/*
        A sticky mode has to be visible from outside the row it was armed on,
        or the DM kills something they meant to capture.
      */}
      {!sharedScreen && nonLethal && (
        <div className="mx-2 mb-1.5 flex flex-wrap items-center gap-2 rounded-lg border border-amber/50 bg-amber/10 px-2.5 py-1.5 text-xs">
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

      {/*
        Reinforcements land at the bottom with a blank pill until the DM says
        where they go. The bar is the prompt for that — asking only the
        creatures that just walked in, never the whole table again.
      */}
      {!sharedScreen && combat.started && arrivals.length > 0 && (
        <div className="mx-2 mb-1.5 flex flex-wrap items-center gap-2 rounded-lg border border-amber/50 bg-amber/10 px-2.5 py-1.5 text-xs">
          <span className="text-amber">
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

      <div className="parchment-roll parchment-roll-top" aria-hidden />

      <div
        ref={listRef}
        className="ck-arena-list relative min-h-0 flex-1 overflow-auto"
      >
        {combat.started && combat.combatants.length > 0 && (
          <div
            className="turn-marker pointer-events-none absolute left-0 z-10 h-3 w-1 rounded-r bg-accent"
            style={{ top: markerTop }}
            aria-hidden
          />
        )}

        {combat.combatants.length === 0 ? (
          <div className="stage-bloom flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
            <BloomCluster size={132} />
            <div className="text-sm font-medium text-text">No encounter yet</div>
            <p className="max-w-sm text-xs leading-relaxed text-muted">{emptyHint}</p>
            <div className="flex flex-wrap justify-center gap-2">
              <button
                type="button"
                className="btn btn-accent"
                onClick={() => {
                  onOpenBestiary?.();
                  onFocusSearch?.();
                }}
              >
                Add creatures
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                disabled={!hasCampaign}
                onClick={() => setLibraryOpen(true)}
              >
                Encounter Library
              </button>
            </div>
          </div>
        ) : (
          combat.combatants.map((c, index) => passesFilter(c, filter) && (
            <div
              key={c.id}
              ref={(el) => {
                if (el) rowRefs.current.set(c.id, el);
                else rowRefs.current.delete(c.id);
              }}
              className={`row-slot ${
                drag.from === index ? 'row-slot-carried' : ''
              } ${combat.started && index === combat.turnIndex ? 'is-spotlit' : ''}`}
              style={rowStyle(index)}
            >
              {combat.started && index === combat.turnIndex && (
                <span className="ck-spotlight-tag">
                  {c.kind === 'pc' ? 'Hero spotlight' : 'Current turn'}
                </span>
              )}
              <CombatantRow
                combatant={c}
                reorderable={
                  !sharedScreen && filter === 'all' && combat.combatants.length > 1
                }
                dragging={drag.from === index}
                gripProps={gripProps(index)}
                hue={hueHex(identityHues.get(c.id))}
                portrait={resolveCombatantPortrait(c, campaign)}
                active={combat.started && index === combat.turnIndex}
                selected={selectedIds.has(c.id)}
                focused={focusIndex === index}
                inspected={docked && inspected?.id === c.id}
                meta={spotlightMeta(c, campaign)}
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
                    setSelectedIds(
                      new Set(
                        combat.combatants
                          .slice(from, to + 1)
                          .filter((row) => passesFilter(row, filter))
                          .map((row) => row.id),
                      ),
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
                  setInspected(c.id);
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
                onTemp={(n) => setTempHp(c.id, n)}
                onOpenStatBlock={() => openStats(c.id)}
                onDeathSave={() => rollDeathSave(c.id)}
                onRevive={() => {
                  reviveCombatant(c.id);
                  pulseRow(c.id, 'revive');
                }}
                nonLethal={nonLethal}
                onNonLethalChange={setNonLethal}
                onAddCondition={() => promptCondition(c.id)}
                onRemoveCondition={(name) => removeCondition(c.id, name)}
                onUseAction={(entry, cost) => applyCombatAction(c.id, entry, cost)}
              />
            </div>
          ))
        )}
      </div>

      <div className="parchment-roll parchment-roll-bottom" aria-hidden />

      {selectedIds.size > 0 && !sharedScreen && (
        <div className="flex flex-wrap items-center gap-2 border-t border-border bg-panel/60 px-4 py-2 text-xs">
          <span className="badge-soft badge-accent">
            {selectedIds.size} selected
          </span>
          <input
            ref={bulkDmgRef}
            className="field-tape w-36 py-0.5 font-mono-stats text-sm tabular-nums"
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
            className="btn btn-sm btn-accent"
            disabled={!bulkDmg.trim()}
            onClick={() => {
              if (applyHpToIds([...selectedIds], bulkDmg, false)) setBulkDmg('');
            }}
          >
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
            Heal
          </button>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={() => setBulkOpen(true)}
          >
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
              openStats(id);
            }}
          >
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
              removeRows(rows);
              setSelectedIds(new Set());
            }}
          >
            Remove
          </button>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={() => setSelectedIds(new Set())}
          >
            Deselect
          </button>
        </div>
      )}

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

      {modalOpen && statBlockTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`${statBlockTarget.name} stats`}
          {...statDialog}
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) {
              setModalOpen(false);
              setStatBlockId(null);
            }
          }}
        >
          <div className="card max-h-[90vh] w-full max-w-lg overflow-auto p-4 shadow-2xl">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-text">
                {statBlockTarget.name}
              </h2>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  className={`btn btn-sm ${adjusting ? 'btn-on' : 'btn-ghost'}`}
                  aria-pressed={adjusting}
                  title="Edit this creature's HP, AC, saves and initiative bonus — this fight only"
                  onClick={() => setAdjusting((on) => !on)}
                >
                  Adjust
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => {
                    setModalOpen(false);
                    setStatBlockId(null);
                  }}
                >
                  Esc
                </button>
              </div>
            </div>
            {sheetFor(statBlockTarget)}
          </div>
        </div>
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
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-text">Keyboard shortcuts</h2>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => setHelpOpen(false)}
              >
                Esc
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
                      Spends the action and logs its attack bonus and damage. You
                      roll; the result goes in the HP field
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
          onCancel={() => setConditionForId(null)}
          onSubmit={(name, rounds) => {
            const combatState = useStore.getState().getActiveCombat();
            const endsOnRound =
              rounds != null && rounds > 0
                ? combatState.round + rounds
                : undefined;
            addCondition(conditionForId, { name, endsOnRound });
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
    {inspector && (
      <aside className="ck-pane" aria-label="Stat block">
        {inspector.handle}
        <div className="ck-inspect-head">
          <div className="flex items-center justify-between gap-2">
            <h2 className="ck-inspect-title" title={inspected?.name}>
              {inspected ? `Inspect: ${inspected.name}` : 'Inspect'}
            </h2>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              title="Hide the stat block pane"
              aria-label="Hide the stat block pane"
              onClick={inspector.onHide}
            >
              »
            </button>
          </div>
          {inspected && (
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                className={`btn btn-sm ${adjusting ? 'btn-on' : ''}`}
                aria-pressed={adjusting}
                title="Edit HP, AC, saves and initiative bonus — this fight only"
                onClick={() => setAdjusting((on) => !on)}
              >
                {adjusting ? 'Done' : 'Adjust'}
              </button>
              {inspected.kind === 'npc' && (
                <button
                  type="button"
                  className="btn btn-sm"
                  title="Add a fresh copy at full HP"
                  onClick={() =>
                    addCombatant(duplicateCombatant(inspected, combat.combatants))
                  }
                >
                  Duplicate
                </button>
              )}
              <button
                type="button"
                className="btn btn-sm btn-danger"
                title={
                  inspected.sourcePartyMemberId
                    ? 'Bench this character. Their sheet stays under Party'
                    : 'Take this combatant out of the fight'
                }
                onClick={() => removeRows([inspected])}
              >
                {inspected.sourcePartyMemberId ? 'Bench' : 'Remove'}
              </button>
            </div>
          )}
        </div>
        <div className="ck-inspect-body">
          {inspected ? (
            // Keyed, so the next sheet opens at its top rather than mid-scroll.
            <div key={inspected.id} className="ck-parchment">
              {sheetFor(inspected)}
            </div>
          ) : (
            <p className="text-sm text-muted">
              Add a combatant to see its stat block here.
            </p>
          )}
        </div>
      </aside>
    )}
    </>
  );
}
