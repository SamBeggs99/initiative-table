import {
  memo,
  useState,
  type CSSProperties,
  type MouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  Eye,
  EyeOff,
  GripVertical,
  Minus,
  Plus,
  RotateCcw,
  Shield,
} from 'lucide-react';
import { HERO_POINT_SESSION_START } from '../../lib/party';
import { isOutCold, isPf2eDead, pf2eDeathThreshold } from '../../lib/damage';
import { useStore } from '../../store';
import {
  combatantRole,
  hiddenHpLabel,
  resolveHpField,
  ROLE_LABEL,
  applyTempHp,
  type CombatantRole,
} from '../../lib/combat';
import type { StatBlockFormModel } from '../../systems';
import type { Combatant, Entry } from '../../types';
import { ConditionChips } from './ConditionChips';
import { HpBar } from './HpBar';
import { DeathSavePips } from './DeathSavePips';
import { ActionStrip } from './ActionStrip';
import { HeroPointPips } from './HeroPointPips';
import { ResourcePips } from './ResourcePips';
import type { ActionCost } from '../../lib/pf2e-actions';
import { DamageTypeSelect } from './DamageTypeSelect';
import { PortraitThumb } from '../ui/Portrait';
import { HitEffect } from './HitEffect';
import { NullableNumberField } from '../ui/NumberField';
import type { PortraitRef } from '../../lib/portrait';

const ROLE_RAIL: Record<CombatantRole, string> = {
  pc: 'bg-heal',
  npc: 'bg-condition',
  monster: 'bg-damage',
  lair: 'bg-amber',
};

function CombatantRowView({
  combatant,
  hue,
  portrait,
  active,
  selected,
  focused,
  form,
  hideHp,
  showInitiative = true,
  combatStarted = false,
  sharedScreen = false,
  reorderable = false,
  dragging = false,
  gripProps,
  flash,
  turnPulse = false,
  damageInputRef,
  damageType,
  onDamageTypeChange,
  onSelect,
  onToggleSelect,
  onUpdate,
  onDamage,
  onHeal,
  onTemp,
  onOpenStatBlock,
  onDeathSave,
  onRevive,
  nonLethal,
  onNonLethalChange,
  onAddCondition,
  onRemoveCondition,
  onUseAction,
}: {
  combatant: Combatant;
  /** Identity colour for this character's class or enemy group. */
  hue?: string;
  /** Portrait reference (store id, or a legacy data URL). */
  portrait?: PortraitRef;
  active: boolean;
  selected: boolean;
  focused: boolean;
  form: StatBlockFormModel;
  hideHp: boolean;
  /** Initiative is collected at Start combat — hide the pill until then. */
  showInitiative?: boolean;
  combatStarted?: boolean;
  sharedScreen?: boolean;
  /** Show the drag grip that hand-sorts the turn order. */
  reorderable?: boolean;
  /** This row is the one currently being dragged. */
  dragging?: boolean;
  gripProps?: Partial<
    Record<
      'onPointerDown' | 'onPointerMove' | 'onPointerUp' | 'onPointerCancel',
      (e: ReactPointerEvent<HTMLElement>) => void
    >
  >;
  flash?: { type?: string; label?: string; n: number };
  turnPulse?: boolean;
  damageInputRef?: (el: HTMLInputElement | null) => void;
  damageType: string;
  onDamageTypeChange: (type: string) => void;
  onSelect: (e: MouseEvent) => void;
  onToggleSelect: () => void;
  onUpdate: (patch: Partial<Combatant>) => void;
  onDamage: (n: number, detail?: string, type?: string) => void;
  onHeal: (n: number) => void;
  onTemp: (n: number) => void;
  onOpenStatBlock: () => void;
  onDeathSave: () => void;
  onRevive: () => void;
  nonLethal?: boolean;
  onNonLethalChange?: (on: boolean) => void;
  onAddCondition: () => void;
  onRemoveCondition: (name: string) => void;
  onUseAction?: (entry: Entry, cost: ActionCost) => void;
}) {
  const patchPartyLive = useStore((s) => s.patchPartyLive);
  const [editingInit, setEditingInit] = useState(false);
  const [dmg, setDmg] = useState('');

  const outCold = isOutCold(combatant);
  const deadMonster =
    combatant.kind !== 'pc' &&
    combatant.hp <= 0 &&
    combatant.kind !== 'lair' &&
    !outCold;
  const downedPc = combatant.kind === 'pc' && combatant.hp <= 0 && !outCold;
  const pf2eDowned = form.showPf2eBlock;
  const dyingValue = combatant.dying ?? 0;
  const woundedValue = combatant.wounded ?? 0;
  const deadPc =
    downedPc &&
    (pf2eDowned ? isPf2eDead(combatant) : combatant.deathSaves.failures >= 3);
  const stablePc =
    downedPc &&
    !deadPc &&
    (pf2eDowned ? dyingValue <= 0 : combatant.deathSaves.successes >= 3);
  const dyingPc = downedPc && !deadPc && !stablePc;
  const setDyingWounded = useStore((s) => s.setDyingWounded);
  const canRevive = combatant.kind !== 'lair' && combatant.hp <= 0;
  const role = combatantRole(combatant);
  const identityLabel =
    combatant.kind === 'pc'
      ? combatant.charClass?.trim()
      : combatant.statBlock?.type?.trim();

  const submitField = (heal: boolean) => {
    const trimmed = dmg.trim();
    if (!trimmed) {
      // Quick ±1 nudge when the field is empty
      if (heal) onHeal(1);
      else onDamage(1, undefined, damageType || undefined);
      return;
    }
    const parsed = resolveHpField(trimmed);
    if (!parsed) return;
    if (parsed.kind !== 'temp' && parsed.amount <= 0) {
      setDmg('');
      return;
    }
    if (parsed.kind === 'temp') {
      onTemp(applyTempHp(combatant.tempHp, parsed.amount, parsed.tempOp ?? 'set'));
    } else if (heal || parsed.kind === 'heal') {
      onHeal(parsed.amount);
    } else {
      onDamage(
        parsed.amount,
        parsed.detail,
        parsed.type || damageType || undefined,
      );
    }
    setDmg('');
  };

  const hitReactionClass = flash
    ? (() => {
        const k = (flash.type ?? '').toLowerCase();
        const parity = flash.n % 2 === 0 ? 'a' : 'b';
        if (k === 'heal' || k === 'revive') return `row-hit-heal-${parity}`;
        if (k === 'temp') return `row-hit-ward-${parity}`;
        if (k === 'miss' || k === 'slain') return '';
        if (k === 'crit' || k === 'downed') return `row-hit-heavy-${parity}`;
        return `row-hit-jolt-${parity}`;
      })()
    : '';

  return (
    <div
      className={`row-combat ${active ? 'row-active row-reveal' : ''} ${
        selected ? 'row-selected row-reveal' : ''
      } ${focused && !active ? 'row-focused' : ''} ${
        deadMonster ? 'row-dead' : ''
      } ${downedPc ? 'row-downed' : ''} ${outCold ? 'row-out-cold' : ''} ${
        turnPulse && active ? 'row-turn-pulse' : ''
      } ${dragging ? 'row-dragging' : ''} ${hitReactionClass}`}
      style={{ ...(hue ? { '--identity': hue } : {}) } as CSSProperties}
      onClick={onSelect}
      onDoubleClick={(e) => {
        e.stopPropagation();
        if (!sharedScreen) onOpenStatBlock();
      }}
    >
      {flash && (
        <HitEffect key={flash.n} type={flash.type} label={flash.label} />
      )}
      <div className="relative z-[2] flex items-center gap-2.5">
        {reorderable && !sharedScreen && (
          <span
            className={`row-grip flex shrink-0 items-center ${dragging ? '' : 'row-affordance'}`}
            title={`Drag to move ${combatant.name} in the turn order (Alt+↑ / Alt+↓)`}
            aria-hidden
            {...gripProps}
            onClick={(e) => e.stopPropagation()}
          >
            <GripVertical size={14} />
          </span>
        )}

        {!sharedScreen && (
          <input
            type="checkbox"
            className="check-box shrink-0"
            checked={selected}
            onChange={(e) => {
              e.stopPropagation();
              onToggleSelect();
            }}
            onClick={(e) => e.stopPropagation()}
            aria-label={`Select ${combatant.name} for bulk damage`}
            title="Select for AoE / bulk HP"
          />
        )}

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 md:flex-nowrap">
            {showInitiative &&
              (editingInit && !sharedScreen ? (
                <NullableNumberField
                  autoFocus
                  className="field w-12 py-0.5 text-center font-mono-stats text-sm tabular-nums"
                  value={combatant.initiative ?? null}
                  onChange={(initiative) => onUpdate({ initiative })}
                  onBlur={() => setEditingInit(false)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') setEditingInit(false);
                  }}
                  onClick={(e) => e.stopPropagation()}
                />
              ) : (
                <button
                  type="button"
                  className={`init-pill ${active ? 'init-pill-active' : ''}`}
                  title={sharedScreen ? undefined : 'Click to edit initiative'}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!sharedScreen) setEditingInit(true);
                  }}
                >
                  {combatant.initiative ?? '—'}
                </button>
              ))}

            <span
              className={`row-role-rail w-[3px] shrink-0 rounded-full ${ROLE_RAIL[role]}`}
              title={ROLE_LABEL[role]}
            >
              <span className="sr-only">{ROLE_LABEL[role]}</span>
            </span>

            {portrait && (
              <button
                type="button"
                className={`row-portrait-btn ${active ? 'row-portrait-active' : ''}`}
                title={
                  sharedScreen
                    ? combatant.name
                    : `Inspect ${combatant.name}`
                }
                aria-label={`Open ${combatant.name} stat sheet`}
                onClick={(e) => {
                  e.stopPropagation();
                  if (!sharedScreen) onOpenStatBlock();
                }}
              >
                <PortraitThumb
                  portraitId={portrait.portraitId}
                  src={portrait.portraitDataUrl}
                  alt=""
                  className="row-portrait-img"
                />
              </button>
            )}

            <button
              type="button"
              className="row-name-btn flex w-32 min-w-0 shrink-0 flex-col text-left lg:w-44"
              title={
                sharedScreen
                  ? combatant.name
                  : identityLabel
                    ? `Open stats — ${combatant.name} (${identityLabel})`
                    : `Open stats — ${combatant.name}`
              }
              onClick={(e) => {
                e.stopPropagation();
                if (!sharedScreen) onOpenStatBlock();
              }}
            >
              <span
                className={`row-name block w-full truncate ${
                  deadMonster ? 'line-through' : ''
                }`}
              >
                {combatant.name}
              </span>
              {identityLabel && (
                <span className="row-subtitle block w-full truncate text-[11px] capitalize text-muted">
                  {identityLabel}
                </span>
              )}
            </button>

            {canRevive && (
              <span className="revive-slot flex shrink-0 items-center gap-1.5">
                {(deadMonster || deadPc) && (
                  <span className="rounded bg-damage/15 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-damage">
                    Dead
                  </span>
                )}
                {dyingPc && (
                  <span className="rounded bg-damage/15 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-damage">
                    Dying{pf2eDowned ? ` ${dyingValue}` : ''}
                  </span>
                )}
                {stablePc && (
                  <span className="rounded bg-heal/15 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-heal">
                    Stable
                  </span>
                )}
                {outCold && (
                  <span
                    className="rounded bg-amber/15 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber"
                    title="Knocked out by non-lethal damage — stable, not dying"
                  >
                    Out cold
                  </span>
                )}
                {!sharedScreen && (
                  <button
                    type="button"
                    className="btn btn-sm btn-heal btn-revive"
                    title={
                      outCold
                        ? `Wake ${combatant.name} at 1 HP`
                        : `Revive ${combatant.name} at 1 HP — clears death saves`
                    }
                    onClick={(e) => {
                      e.stopPropagation();
                      onRevive();
                    }}
                  >
                    <RotateCcw size={11} className="btn-revive-glyph" aria-hidden />
                    <span>{outCold ? 'Wake' : 'Revive'}</span>
                  </button>
                )}
              </span>
            )}

            <div
              className={`order-last flex w-full min-w-0 flex-wrap items-center gap-1.5 md:order-none md:w-auto md:flex-1 ${
                deadMonster ? 'pointer-events-none opacity-60' : ''
              }`}
              onClick={(e) => {
                if (e.target !== e.currentTarget) e.stopPropagation();
              }}
            >
              {sharedScreen ? (
                combatant.conditions.length > 0 && (
                  <ConditionChips
                    conditions={combatant.conditions}
                    onRemove={() => undefined}
                    onAdd={() => undefined}
                    addButtonClassName="hidden"
                  />
                )
              ) : (
                <>
                  <ConditionChips
                    conditions={combatant.conditions}
                    onRemove={onRemoveCondition}
                    onAdd={onAddCondition}
                    addButtonClassName="row-affordance"
                  />
                  <ResourcePips
                    combatant={combatant}
                    form={form}
                    active={active}
                    combatStarted={combatStarted}
                    onToggleReaction={() =>
                      onUpdate({ reactionUsed: !combatant.reactionUsed })
                    }
                    onToggleConcentration={() =>
                      onUpdate({ concentrating: !combatant.concentrating })
                    }
                    onSpendLegendary={() =>
                      onUpdate({
                        legendaryActions: {
                          ...combatant.legendaryActions,
                          used: Math.min(
                            combatant.legendaryActions.max,
                            combatant.legendaryActions.used + 1,
                          ),
                        },
                      })
                    }
                    onSpendResistance={() =>
                      onUpdate({
                        legendaryResistance: {
                          ...combatant.legendaryResistance,
                          used: Math.min(
                            combatant.legendaryResistance.max,
                            combatant.legendaryResistance.used + 1,
                          ),
                        },
                      })
                    }
                    onRestoreResistance={() =>
                      onUpdate({
                        legendaryResistance: {
                          ...combatant.legendaryResistance,
                          used: Math.max(0, combatant.legendaryResistance.used - 1),
                        },
                      })
                    }
                    onRestoreLegendary={() =>
                      onUpdate({
                        legendaryActions: {
                          ...combatant.legendaryActions,
                          used: Math.max(0, combatant.legendaryActions.used - 1),
                        },
                      })
                    }
                    onRestoreLimited={(name) =>
                      onUpdate({
                        limitedUses: combatant.limitedUses.map((u) =>
                          u.name === name ? { ...u, used: Math.max(0, u.used - 1) } : u,
                        ),
                      })
                    }
                    onSpendLimited={(name) =>
                      onUpdate({
                        limitedUses: combatant.limitedUses.map((u) =>
                          u.name === name
                            ? { ...u, used: Math.min(u.max, u.used + 1) }
                            : u,
                        ),
                      })
                    }
                    onSpendAction={() =>
                      onUpdate({
                        actionsRemaining: Math.max(
                          0,
                          (combatant.actionsRemaining ?? 3) - 1,
                        ),
                      })
                    }
                    onRestoreActions={() =>
                      onUpdate({ actionsRemaining: 3, mapPenalty: 0 })
                    }
                  />

                </>
              )}
            </div>

            {/* AC readout */}
            <span
              className="vital-pair inline-flex shrink-0 items-center gap-1"
              title={`Armor Class ${combatant.ac}`}
            >
              <Shield size={12} className="text-muted" aria-hidden />
              <b>{combatant.ac}</b>
            </span>

            {form.showPf2eBlock && combatant.kind === 'pc' && (
              <HeroPointPips
                value={combatant.heroPoints ?? HERO_POINT_SESSION_START}
                readOnly={sharedScreen}
                compact
                onChange={
                  sharedScreen
                    ? undefined
                    : (next) => {
                        if (combatant.sourcePartyMemberId) {
                          patchPartyLive(combatant.sourcePartyMemberId, {
                            heroPoints: next,
                          });
                        } else {
                          onUpdate({ heroPoints: next });
                        }
                      }
                }
              />
            )}

            {/* Unified inline HP stepper: seamless [ - | HP | + ] */}
            {!sharedScreen && (
              <div
                className={`hp-stepper shrink-0 ${
                  deadMonster ? 'pointer-events-none opacity-45' : ''
                }`}
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  disabled={deadMonster}
                  className={`hp-stepper-btn hp-stepper-btn-dmg ${
                    dmg.trim() ? 'is-armed' : ''
                  }`}
                  title={
                    dmg.trim()
                      ? `Apply ${dmg.trim()} damage (Enter)`
                      : 'Deal 1 damage (or type a number/roll first)'
                  }
                  aria-label={`Apply damage to ${combatant.name}`}
                  onClick={() => submitField(false)}
                >
                  <Minus size={12} aria-hidden />
                </button>
                <input
                  ref={(el) => {
                    damageInputRef?.(el);
                  }}
                  className="hp-stepper-input"
                  placeholder="HP"
                  value={dmg}
                  onChange={(e) => setDmg(e.target.value)}
                  onClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      submitField(e.shiftKey);
                    }
                  }}
                  disabled={deadMonster}
                  aria-label={`Damage ${combatant.name}`}
                  title="Enter = damage · Shift+Enter = heal · +12 = heal · *5 = add temp · t8 = set temp · 2d6+3 = roll"
                />
                <button
                  type="button"
                  disabled={deadMonster}
                  className={`hp-stepper-btn hp-stepper-btn-heal ${
                    dmg.trim() ? 'is-armed' : ''
                  }`}
                  title={
                    dmg.trim()
                      ? `Heal ${dmg.trim()} HP (Shift+Enter)`
                      : 'Heal 1 HP (or type a number/roll first)'
                  }
                  aria-label={`Heal ${combatant.name}`}
                  onClick={() => submitField(true)}
                >
                  <Plus size={12} aria-hidden />
                </button>
              </div>
            )}

            {/* HP numeric & bar */}
            <div
              className={`row-dim flex items-center gap-2 ${
                sharedScreen
                  ? 'min-w-[10rem] flex-1 sm:max-w-xs'
                  : 'min-w-[9rem] flex-1 md:w-44 md:flex-none md:shrink-0 lg:w-52'
              }`}
            >
              <span className="row-hp w-[4.5rem] shrink-0 text-right font-mono-stats text-xs font-semibold tabular-nums text-text sm:text-sm">
                {hideHp || combatant.hidden || sharedScreen ? (
                  <span className="text-condition">{hiddenHpLabel(combatant)}</span>
                ) : (
                  <>
                    <span className={combatant.hp <= 0 ? 'text-damage' : ''}>
                      {combatant.hp}
                    </span>
                    <span className="text-muted">/{combatant.maxHp}</span>
                    {combatant.tempHp > 0 && (
                      <span className="text-heal"> +{combatant.tempHp}</span>
                    )}
                  </>
                )}
              </span>
              <div className="min-w-0 flex-1">
                <HpBar combatant={combatant} />
              </div>
            </div>

            {!sharedScreen && (
              <button
                type="button"
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded transition-colors ${
                  combatant.hidden
                    ? 'bg-condition/15 text-condition'
                    : 'row-affordance text-muted/75 hover:bg-panel-2 hover:text-text'
                }`}
                title={
                  combatant.hidden
                    ? 'HP banded on shared screen — click to show exact HP'
                    : 'Hide exact HP on shared screen'
                }
                aria-label={
                  combatant.hidden
                    ? `Show exact HP for ${combatant.name}`
                    : `Hide exact HP for ${combatant.name}`
                }
                onClick={(e) => {
                  e.stopPropagation();
                  onUpdate({ hidden: !combatant.hidden });
                }}
              >
                {combatant.hidden ? (
                  <EyeOff size={13} aria-hidden />
                ) : (
                  <Eye size={13} aria-hidden />
                )}
              </button>
            )}
          </div>

          {!sharedScreen && (active || selected) && (
            <div
              className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-border/50 pt-2"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="min-w-0 flex-1">
                {onUseAction &&
                  (combatant.statBlock?.actions?.length ?? 0) > 0 && (
                    <ActionStrip
                      actions={combatant.statBlock!.actions}
                      actionCosts={combatant.statBlock!.pf2e?.actionCosts}
                      actionsRemaining={combatant.actionsRemaining ?? 3}
                      showCosts={form.showPf2eBlock}
                      disabled={deadMonster}
                      onUse={onUseAction}
                    />
                  )}
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <DamageTypeSelect
                  value={damageType}
                  onChange={onDamageTypeChange}
                  className="w-[6.5rem]"
                />
                {onNonLethalChange && (
                  <button
                    type="button"
                    className={`btn btn-sm ${nonLethal ? 'btn-on' : 'btn-ghost'}`}
                    aria-pressed={nonLethal === true}
                    title={
                      nonLethal
                        ? 'Armed: damage knocks out instead of killing. Click to go back to lethal.'
                        : 'Pull your punches — damage that drops someone knocks them out instead'
                    }
                    onClick={() => onNonLethalChange(!nonLethal)}
                  >
                    Non-lethal
                  </button>
                )}
              </div>
            </div>
          )}

          {downedPc && !sharedScreen && !form.showPf2eBlock && (
            <div
              className="mt-1.5 flex flex-wrap items-center gap-2"
              onClick={(e) => e.stopPropagation()}
            >
              <span className="section-title">Death</span>
              <DeathSavePips
                successes={combatant.deathSaves.successes}
                failures={combatant.deathSaves.failures}
              />
              {dyingPc && (
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={onDeathSave}
                >
                  Roll death save
                </button>
              )}
            </div>
          )}

          {form.showPf2eBlock &&
            combatant.kind === 'pc' &&
            !sharedScreen &&
            (downedPc || woundedValue > 0) && (
              <div
                className="mt-1.5 flex flex-wrap items-center gap-2"
                onClick={(e) => e.stopPropagation()}
              >
                {downedPc && (
                  <ValueStepper
                    label="Dying"
                    value={dyingValue}
                    max={pf2eDeathThreshold(combatant)}
                    tone="text-damage"
                    title={`Dead at Dying ${pf2eDeathThreshold(combatant)}`}
                    onChange={(n) => setDyingWounded(combatant.id, { dying: n })}
                  />
                )}
                <ValueStepper
                  label="Wounded"
                  value={woundedValue}
                  max={9}
                  tone="text-amber"
                  title="Added to Dying the next time they drop. Clears on Treat Wounds or a rest at full HP."
                  onChange={(n) => setDyingWounded(combatant.id, { wounded: n })}
                />
                {dyingPc && (
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    title={`Flat check, DC ${10 + dyingValue}`}
                    onClick={onDeathSave}
                  >
                    Recovery check
                  </button>
                )}
              </div>
            )}
        </div>
      </div>
    </div>
  );
}

/** A small "Label − N +" control for a PF2e valued state. */
function ValueStepper({
  label,
  value,
  max,
  tone,
  title,
  onChange,
}: {
  label: string;
  value: number;
  max: number;
  tone: string;
  title?: string;
  onChange: (n: number) => void;
}) {
  return (
    <span className="flex items-center gap-1" title={title}>
      <span className="section-title">{label}</span>
      <button
        type="button"
        className="btn btn-sm btn-ghost px-1.5"
        aria-label={`Lower ${label}`}
        disabled={value <= 0}
        onClick={() => onChange(value - 1)}
      >
        <Minus size={11} aria-hidden />
      </button>
      <span
        className={`min-w-4 text-center font-mono-stats text-sm font-bold tabular-nums ${tone}`}
        aria-label={`${label} ${value}`}
      >
        {value}
      </span>
      <button
        type="button"
        className="btn btn-sm btn-ghost px-1.5"
        aria-label={`Raise ${label}`}
        disabled={value >= max}
        onClick={() => onChange(value + 1)}
      >
        <Plus size={11} aria-hidden />
      </button>
    </span>
  );
}

export const CombatantRow = memo(CombatantRowView);
