import { useRef, useState } from 'react';
import { Modal } from './Modal';
import { NullableNumberField } from './NumberField';
import type { ConditionDef } from '../../systems/types';
import { findConditionDef } from '../../lib/condition-def';

export function PromptDialog({
  title,
  label,
  defaultValue = '',
  placeholder,
  confirmLabel = 'OK',
  multiline = false,
  onSubmit,
  onCancel,
}: {
  title: string;
  label?: string;
  defaultValue?: string;
  placeholder?: string;
  confirmLabel?: string;
  multiline?: boolean;
  onSubmit: (value: string) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(defaultValue);
  const [prevDefault, setPrevDefault] = useState(defaultValue);
  const inputRef = useRef<HTMLInputElement | HTMLTextAreaElement>(null);

  if (prevDefault !== defaultValue) {
    setPrevDefault(defaultValue);
    setValue(defaultValue);
  }

  const submit = () => onSubmit(value);

  return (
    <Modal
      title={title}
      onClose={onCancel}
      size={multiline ? 'md' : 'sm'}
      initialFocusRef={inputRef}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" onClick={submit}>
            {confirmLabel}
          </button>
        </>
      }
    >
      {label && (
        <label className="mb-1 block text-xs text-muted" htmlFor="prompt-field">
          {label}
        </label>
      )}
      {multiline ? (
        <textarea
          id="prompt-field"
          ref={inputRef as React.RefObject<HTMLTextAreaElement>}
          className="field min-h-28 w-full"
          value={value}
          placeholder={placeholder}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
              e.preventDefault();
              submit();
            }
          }}
        />
      ) : (
        <input
          id="prompt-field"
          ref={inputRef as React.RefObject<HTMLInputElement>}
          className="field w-full"
          value={value}
          placeholder={placeholder}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              submit();
            }
          }}
        />
      )}
    </Modal>
  );
}

export function ConfirmDialog({
  title,
  message,
  confirmLabel = 'Confirm',
  danger = false,
  onConfirm,
  onCancel,
}: {
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const confirmRef = useRef<HTMLButtonElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

  return (
    <Modal
      title={title}
      onClose={onCancel}
      size="sm"
      // Destructive dialogs open on Cancel so a stray Enter cannot delete.
      initialFocusRef={danger ? cancelRef : confirmRef}
      footer={
        <>
          <button
            ref={cancelRef}
            type="button"
            className="btn btn-ghost"
            onClick={onCancel}
          >
            Cancel
          </button>
          <button
            ref={confirmRef}
            type="button"
            className={danger ? 'btn btn-danger' : 'btn btn-primary'}
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </>
      }
    >
      <p className="text-sm text-muted">{message}</p>
    </Modal>
  );
}

/**
 * Condition prompt used by the combat row: name, optional expiry and, for a
 * valued condition in the campaign's system (Frightened 2, Clumsy 1), its value.
 */
export function ConditionDialog({
  conditionSet,
  onSubmit,
  onCancel,
}: {
  /** The campaign system's conditions, for suggestions and valued lookups. */
  conditionSet?: ConditionDef[];
  onSubmit: (name: string, rounds: number | null, value?: number) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState('');
  const [rounds, setRounds] = useState('');
  const [value, setValue] = useState<number | null>(1);
  const nameRef = useRef<HTMLInputElement>(null);
  const def = findConditionDef(conditionSet, name);
  const valued = def?.valued === true;

  const submit = () => {
    if (!name.trim()) return;
    const n = Number(rounds);
    onSubmit(
      // The system's own spelling, so ticking and lookups find it later.
      def?.name ?? name.trim(),
      rounds && n > 0 ? n : null,
      valued ? Math.max(1, value ?? 1) : undefined,
    );
  };

  return (
    <Modal
      title="Add condition"
      onClose={onCancel}
      size="sm"
      initialFocusRef={nameRef}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!name.trim()}
            onClick={submit}
          >
            Add
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <label className="block text-xs text-muted">
          Condition
          <input
            ref={nameRef}
            className="field mt-1 w-full"
            value={name}
            placeholder="Frightened, Poisoned…"
            list={conditionSet ? 'condition-suggestions' : undefined}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && name.trim()) {
                e.preventDefault();
                submit();
              }
            }}
          />
          {conditionSet && (
            <datalist id="condition-suggestions">
              {conditionSet.map((c) => (
                <option key={c.id} value={c.name} />
              ))}
            </datalist>
          )}
        </label>
        {valued && (
          <label className="block text-xs text-muted">
            Value
            <NullableNumberField
              min={1}
              className="field mt-1 w-full"
              value={value}
              placeholder="1"
              onChange={setValue}
            />
            {def?.ticksDown === 'turn-end' && (
              <span className="mt-1 block">Drops by 1 at the end of each of their turns.</span>
            )}
          </label>
        )}
        <label className="block text-xs text-muted">
          Expires in rounds (blank = none)
          <NullableNumberField
            min={1}
            className="field mt-1 w-full"
            // Blank is meaningful here — a condition with no expiry — so this
            // is nullable rather than defaulting to 0 rounds.
            value={rounds === '' ? null : Number(rounds)}
            placeholder="e.g. 3"
            onChange={(n) => setRounds(n == null ? '' : String(n))}
          />
        </label>
      </div>
    </Modal>
  );
}
