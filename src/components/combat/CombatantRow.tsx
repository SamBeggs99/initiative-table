import {
  memo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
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
  /** Optional portrait resolved from party / NPC / stat block. */
  /** Portrait reference (store id, or a legacy data URL). */
  portrait?: PortraitRef;
  active: boolean;
  selected: boolean;
  focused: boolean;
  form: StatBlockFormModel;
  hideHp: boolean;
  /** Initiative is collected at Start combat — hide the pill until then. */
  showInitiative?: boolean;
  /**
   * Initiative is running. Distinct from `active`, which is true only for the
   * one row taking its turn: a resource cue needs to tell "not yet in a fight"
   * apart from "somebody else's turn", and those are the same `!active`.
   */
  combatStarted?: boolean;
  sharedScreen?: boolean;
  /** Show the drag grip that hand-sorts the turn order. */
  reorderable?: boolean;
  /** This row is the one currently being dragged. */
  dragging?: boolean;
  /**
   * Pointer handlers that drive the reorder. They live on the grip alone, so
   * the rest of the row keeps its ordinary text selection and click behaviour.
   */
  gripProps?: Partial<
    Record<
      'onPointerDown' | 'onPointerMove' | 'onPointerUp' | 'onPointerCancel',
      (e: ReactPointerEvent<HTMLElement>) => void
    >
  >;
  flash?: { type?: string; n: number };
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
  /** Armed tracker-wide: damage typed into this row lands as a pulled punch. */
  nonLethal?: boolean;
  onNonLethalChange?: (on: boolean) => void;
  onAddCondition: () => void;
  onRemoveCondition: (name: string) => void;
  /** Spend action cost (PF2e) and/or roll structured damage onto the selection. */
  onUseAction?: (entry: Entry, cost: ActionCost) => void;
}) {
  const patchPartyLive = useStore((s) => s.patchPartyLive);
  const [editingInit, setEditingInit] = useState(false);
  const [dmg, setDmg] = useState('');

  // Out cold is its own state, and deliberately not dressed as death: no
  // strike-through, no red, and for a hero no death saves ticking down.
  const outCold = isOutCold(combatant);
  const deadMonster =
    combatant.kind !== 'pc' &&
    combatant.hp <= 0 &&
    combatant.kind !== 'lair' &&
    !outCold;
  const downedPc = combatant.kind === 'pc' && combatant.hp <= 0 && !outCold;
  // PF2e reads Dying / Wounded; 5e reads the death-save pips.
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
    const parsed = resolveHpField(dmg);
    if (!parsed) return;
    if (parsed.kind === 'temp') {
      onTemp(applyTempHp(combatant.tempHp, parsed.amount, parsed.tempOp ?? 'set'));
    }
    else if (heal || parsed.kind === 'heal') onHeal(parsed.amount);
    else {
      onDamage(
        parsed.amount,
        parsed.detail,
        parsed.type || damageType || undefined,
      );
    }
    setDmg('');
  };

  return (
    <div
      className={`row-combat px-3 py-2 ${active ? 'row-active row-reveal' : ''} ${
        selected ? 'row-selected row-reveal' : ''
      } ${focused && !active ? 'row-focused' : ''} ${
        deadMonster ? 'row-dead' : ''
      } ${downedPc ? 'row-downed' : ''} ${outCold ? 'row-out-cold' : ''} ${
        turnPulse && active ? 'row-turn-pulse' : ''
      } ${dragging ? 'row-dragging' : ''}`}
      style={
        // The hit colour now lives on the effect layer itself (HitEffect sets
        // --fx), so the row no longer carries a --flash var for it.
        { ...(hue ? { '--identity': hue } : {}) } as CSSProperties
      }
      onClick={onSelect}
      onDoubleClick={(e) => {
        e.stopPropagation();
        if (!sharedScreen) onOpenStatBlock();
      }}
    >
      {/* Keyed on the hit sequence so a second hit replays rather than being
          swallowed by the animation still running from the first. */}
      {flash && <HitEffect key={flash.n} type={flash.type} />}
      <div className="relative z-[2] flex items-start gap-2.5">
        {reorderable && !sharedScreen && (
          <span
            // Stays visible while carried, so the grip does not vanish from
            // under the cursor when the pointer leaves the row's own bounds.
            className={`row-grip mt-1 ${dragging ? '' : 'row-affordance'}`}
            title={`Drag to move ${combatant.name} in the turn order (Alt+↑ / Alt+↓ from the keyboard)`}
            aria-hidden
            {...gripProps}
            onClick={(e) => e.stopPropagation()}
          >
            ⠿
          </span>
        )}

        {!sharedScreen && (
          <input
            type="checkbox"
            className="mt-1.5 accent-[var(--color-accent)]"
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
          {/*
            One line per combatant: who on the left, the numbers on the right,
            and everything about their state — conditions, resources, the
            damage-type and non-lethal controls — in the lane between, which
            used to be empty. On narrow screens the lane drops to its own line.
          */}
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 md:flex-nowrap">
            {showInitiative &&
              (editingInit && !sharedScreen ? (
                <NullableNumberField
                  autoFocus
                  className="field w-14 py-0.5 text-center font-mono-stats text-base tabular-nums"
                  // Nullable, not 0: a blank initiative means "not rolled yet",
                  // which sorts and reads differently from an initiative of 0.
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
                  title={sharedScreen ? undefined : 'Edit initiative'}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!sharedScreen) setEditingInit(true);
                  }}
                >
                  {combatant.initiative ?? '—'}
                </button>
              ))}

            <span
              className={`h-4 w-[3px] shrink-0 rounded-full ${ROLE_RAIL[role]}`}
              title={ROLE_LABEL[role]}
            >
              <span className="sr-only">{ROLE_LABEL[role]}</span>
            </span>

            {hue && <span className="identity-swatch" aria-hidden />}

            <PortraitThumb
              portraitId={portrait?.portraitId}
              src={portrait?.portraitDataUrl}
              alt=""
              size={sharedScreen ? 'sm' : 'xs'}
            />

            <button
              type="button"
              className={`row-name w-32 min-w-0 shrink-0 truncate text-left text-[0.95rem] lg:w-44 ${
                deadMonster ? 'line-through' : ''
              }`}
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
              {combatant.name}
            </button>

            {/*
              Down is a state the DM has to be able to undo in one tap — a
              raise dead, a healing word on a dying hero — so the badge and the
              way back sit beside the name and never fade with the row.
            */}
            {canRevive && (
              <span className="revive-slot flex shrink-0 items-center gap-1.5">
                {(deadMonster || deadPc) && (
                  <span className="rounded-sm bg-damage/15 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-damage">
                    Dead
                  </span>
                )}
                {dyingPc && (
                  <span className="rounded-sm bg-damage/15 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-damage">
                    Dying{pf2eDowned ? ` ${dyingValue}` : ''}
                  </span>
                )}
                {stablePc && (
                  <span className="rounded-sm bg-heal/15 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-heal">
                    Stable
                  </span>
                )}
                {outCold && (
                  <span
                    className="rounded-sm bg-amber/15 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber"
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
                    <span className="btn-revive-glyph" aria-hidden>
                      ↺
                    </span>{' '}
                    {outCold ? 'Wake' : 'Revive'}
                  </button>
                )}
              </span>
            )}

            <div
              className={`order-last flex w-full min-w-0 flex-wrap items-center gap-1.5 md:order-none md:w-auto md:flex-1 ${
                deadMonster ? 'pointer-events-none opacity-60' : ''
              }`}
              // Its controls keep their clicks; the empty lane still selects the row.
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

                  <div className="row-tools ml-auto shrink-0 items-center gap-1.5">
                    <DamageTypeSelect
                      value={damageType}
                      onChange={onDamageTypeChange}
                      className="row-affordance w-[6.5rem]"
                    />
                    {onNonLethalChange && (
                      <button
                        type="button"
                        // Fades with the rest of the strip even when armed: nine
                        // lit copies is noise, and the banner above the tape is
                        // what keeps the mode visible.
                        className={`row-affordance btn btn-sm ${nonLethal ? 'btn-on' : 'btn-ghost'}`}
                        aria-pressed={nonLethal === true}
                        title={
                          nonLethal
                            ? 'Armed: damage knocks out instead of killing. Click to go back to lethal.'
                            : 'Pull your punches — damage that drops someone knocks them out instead'
                        }
                        onClick={(e) => {
                          e.stopPropagation();
                          onNonLethalChange(!nonLethal);
                        }}
                      >
                        Non-lethal
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>

            <span className="vital-pair shrink-0">
              AC <b>{combatant.ac}</b>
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

            {!sharedScreen && (
              <label
                className={`shrink-0 ${deadMonster ? 'pointer-events-none opacity-60' : ''}`}
                onClick={(e) => e.stopPropagation()}
              >
                <input
                  ref={(el) => {
                    damageInputRef?.(el);
                  }}
                  className={`row-quiet field-tape w-20 shrink-0 py-0.5 font-mono-stats text-sm tabular-nums ${
                    dmg ? 'row-quiet-held' : ''
                  }`}
                  placeholder="dmg"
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
                  title="12 or -12 = damage (temp first). +12 or h12 = heal, capped at max HP. *5 = add temp. t8 = replace temp. Dice: 2d6+3. Type: 12 fire"
                />
              </label>
            )}

            <div
              className={`row-dim flex items-center gap-2 ${
                sharedScreen
                  ? 'min-w-[10rem] flex-1 sm:max-w-xs'
                  : 'min-w-[9rem] flex-1 md:w-48 md:flex-none md:shrink-0 lg:w-56'
              }`}
            >
              <span className="row-hp w-[4.5rem] shrink-0 text-right font-mono-stats text-sm font-semibold tabular-nums text-text">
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
                className={`shrink-0 text-[10px] transition-colors ${
                  combatant.hidden
                    ? 'text-condition'
                    : 'row-affordance text-muted/70 hover:text-text'
                }`}
                title={
                  combatant.hidden ? 'Show exact HP' : 'Hide HP on shared screen'
                }
                onClick={(e) => {
                  e.stopPropagation();
                  onUpdate({ hidden: !combatant.hidden });
                }}
              >
                {combatant.hidden ? 'banded' : 'hide'}
              </button>
            )}
          </div>

          {!sharedScreen &&
            onUseAction &&
            (active || selected) &&
            (combatant.statBlock?.actions?.length ?? 0) > 0 && (
              <div className="mt-1">
                <ActionStrip
                  actions={combatant.statBlock!.actions}
                  actionCosts={combatant.statBlock!.pf2e?.actionCosts}
                  actionsRemaining={combatant.actionsRemaining ?? 3}
                  showCosts={form.showPf2eBlock}
                  disabled={deadMonster}
                  onUse={onUseAction}
                />
              </div>
            )}

          {/* Death-save pips are 5e's; a PF2e character tracks Dying and Wounded. */}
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

          {/*
            PF2e downed state: Dying and Wounded, each a stepper. Wounded stays
            on a hero who is back up, because the next drop starts from it.
          */}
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
        −
      </button>
      <span className={`min-w-4 text-center text-sm font-bold tabular-nums ${tone}`} aria-label={`${label} ${value}`}>
        {value}
      </span>
      <button
        type="button"
        className="btn btn-sm btn-ghost px-1.5"
        aria-label={`Raise ${label}`}
        disabled={value >= max}
        onClick={() => onChange(value + 1)}
      >
        +
      </button>
    </span>
  );
}

type CombatantRowProps = Parameters<typeof CombatantRowView>[0];
type AnyFn = (...args: never[]) => unknown;
type GripKey = keyof NonNullable<CombatantRowProps['gripProps']>;

const MemoRow = memo(CombatantRowView);

/**
 * The tracker renders every row on every change, and hands each one about
 * twenty fresh closures, so a plain memo never skipped anything: one goblin's
 * hit point re-rendered the whole tape.
 *
 * This shell is cheap. It swaps every callback for a proxy whose identity is
 * fixed for the row's life and which always calls the newest handler, then
 * renders the memoised row. The row now re-renders only when its own data
 * (combatant, active, selected, flash, …) changes, and still never runs a
 * stale handler — shift-select, for one, reads the current roster.
 */
export function CombatantRow(props: CombatantRowProps) {
  const latest = useRef(props);
  latest.current = props;
  const proxies = useRef<Record<string, AnyFn>>({});
  const grip = useRef<CombatantRowProps['gripProps'] | null>(null);

  const stable: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(props)) {
    if (typeof value === 'function') {
      stable[key] = proxies.current[key] ??= ((...args: unknown[]) =>
        (latest.current as unknown as Record<string, (...a: unknown[]) => unknown>)[key]?.(
          ...args,
        )) as AnyFn;
    } else {
      stable[key] = value;
    }
  }
  if (props.gripProps) {
    grip.current ??= Object.fromEntries(
      (Object.keys(props.gripProps) as GripKey[]).map((k) => [
        k,
        (e: ReactPointerEvent<HTMLElement>) => latest.current.gripProps?.[k]?.(e),
      ]),
    );
    stable.gripProps = grip.current;
  }
  return <MemoRow {...(stable as CombatantRowProps)} />;
}
