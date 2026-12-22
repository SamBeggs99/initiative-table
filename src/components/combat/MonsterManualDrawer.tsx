import { useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Heart,
  Image as ImageIcon,
  Shield,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type { ActionCost } from '../../lib/pf2e-actions';
import { autoAssignPortraitId } from '../../lib/portrait-bank';
import type { StatBlockFormModel } from '../../systems';
import type { Combatant, Entry, System } from '../../types';
import { PortraitBankGrid } from '../ui/Portrait';
import { CombatantAdjust } from './CombatantAdjust';
import { CombatantInspect } from './CombatantInspect';

/**
 * Non-blocking Monster Manual–styled side stat card docked alongside the
 * initiative tracker so the DM can read stats, adjust fight-local numbers, swap
 * headshots, and roll attacks without covering the turn order.
 */
export function MonsterManualDrawer({
  combatant,
  system,
  form,
  canCycle,
  onPrev,
  onNext,
  onClose,
  onPatch,
  onUseAction,
}: {
  combatant: Combatant;
  system: System;
  form: StatBlockFormModel;
  canCycle: boolean;
  onPrev: () => void;
  onNext: () => void;
  onClose: () => void;
  onPatch: (patch: Partial<Combatant>) => void;
  onUseAction: (entry: Entry, cost: ActionCost) => void;
}) {
  const [adjusting, setAdjusting] = useState(false);
  const [bankOpen, setBankOpen] = useState(false);

  const canSwapPortrait = Boolean(combatant.statBlock);
  const activePortraitId =
    combatant.statBlock?.portraitId ??
    autoAssignPortraitId({
      name: combatant.statBlock?.name ?? combatant.name,
      type: combatant.statBlock?.type,
      charClass: combatant.charClass,
      kind: combatant.kind === 'pc' ? 'pc' : 'monster',
    });

  return (
    <aside
      aria-label={`${combatant.name} stat sheet`}
      className="mm-drawer mm-drawer-in flex h-full w-full shrink-0 flex-col border-l border-accent/40 md:w-[22.5rem] xl:w-[25.5rem]"
    >
      {/* Classic Monster Manual ornamental top bar */}
      <div className="mm-cap" aria-hidden />

      {/* Compact chrome: live AC/HP strip, Portrait bank, Adjust toggle, page-turner & close */}
      <div className="mm-chrome flex shrink-0 items-center justify-between gap-2 px-3.5 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="font-mono-stats text-[10px] font-bold uppercase tracking-widest text-accent">
            Tome Sheet
          </span>
          <span className="h-3 w-px bg-border/80" aria-hidden />
          <span className="inline-flex items-center gap-1 font-mono-stats text-[11px] tabular-nums text-text">
            <Shield size={11} className="text-muted" aria-hidden />
            {combatant.ac}
          </span>
          <span className="inline-flex items-center gap-1 font-mono-stats text-[11px] tabular-nums text-text">
            <Heart size={11} className="text-damage" aria-hidden />
            {combatant.hp}/{combatant.maxHp}
            {combatant.tempHp > 0 ? `+${combatant.tempHp}` : ''}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          {canSwapPortrait && (
            <button
              type="button"
              className={`btn btn-sm px-1.5 ${bankOpen ? 'btn-on' : 'btn-ghost'}`}
              aria-pressed={bankOpen}
              title="Swap headshot from the Portrait Bank"
              aria-label="Swap headshot"
              onClick={() => setBankOpen((on) => !on)}
            >
              <ImageIcon size={12} aria-hidden />
            </button>
          )}
          <button
            type="button"
            className={`btn btn-sm px-1.5 ${adjusting ? 'btn-on' : 'btn-ghost'}`}
            aria-pressed={adjusting}
            title="Edit this creature's HP, AC, saves and initiative bonus — this fight only"
            onClick={() => setAdjusting((on) => !on)}
          >
            <SlidersHorizontal size={12} aria-hidden />
            <span className="hidden sm:inline">Adjust</span>
          </button>
          {canCycle && (
            <>
              <button
                type="button"
                className="btn btn-ghost btn-sm px-1"
                onClick={onPrev}
                title="Previous combatant"
                aria-label="Previous combatant"
              >
                <ChevronLeft size={14} aria-hidden />
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm px-1"
                onClick={onNext}
                title="Next combatant"
                aria-label="Next combatant"
              >
                <ChevronRight size={14} aria-hidden />
              </button>
            </>
          )}
          <button
            type="button"
            className="btn btn-ghost btn-sm px-1.5"
            onClick={onClose}
            title="Close sheet (Esc)"
            aria-label="Close stat sheet"
          >
            <X size={14} aria-hidden />
          </button>
        </div>
      </div>

      {/* Scrollable Monster Manual page body */}
      <div className="mm-page min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3">
        {bankOpen && combatant.statBlock && (
          <div className="mb-3">
            <PortraitBankGrid
              compact
              selectedId={activePortraitId}
              autoHint={{
                name: combatant.statBlock.name,
                type: combatant.statBlock.type,
                kind: 'monster',
              }}
              onSelect={(portraitId) => {
                if (!combatant.statBlock) return;
                onPatch({
                  statBlock: {
                    ...combatant.statBlock,
                    portraitId,
                    portraitDataUrl: undefined,
                  },
                });
              }}
            />
          </div>
        )}
        {adjusting ? (
          <CombatantAdjust
            combatant={combatant}
            system={system}
            onPatch={onPatch}
          />
        ) : (
          <CombatantInspect
            combatant={combatant}
            form={form}
            liveActions={
              combatant.statBlock
                ? {
                    remaining: combatant.actionsRemaining ?? 3,
                    onUse: onUseAction,
                  }
                : undefined
            }
          />
        )}
      </div>

      {/* Classic Monster Manual ornamental bottom bar */}
      <div className="mm-cap mm-cap-bottom" aria-hidden />
    </aside>
  );
}
