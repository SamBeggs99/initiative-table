import { Plus, X } from 'lucide-react';
import type { ActiveCondition } from '../../types';

export function ConditionChips({
  conditions,
  onRemove,
  onAdd,
  addButtonClassName = '',
}: {
  conditions: ActiveCondition[];
  onRemove: (name: string) => void;
  onAdd: () => void;
  addButtonClassName?: string;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1">
      {conditions.map((c) => (
        <button
          key={`${c.name}-${c.value ?? ''}-${c.endsOnRound ?? ''}`}
          type="button"
          className="badge-condition group inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium transition-opacity hover:opacity-85"
          title="Click to remove condition"
          onClick={() => onRemove(c.name)}
        >
          <span>
            {c.name}
            {c.value != null ? ` ${c.value}` : ''}
          </span>
          <X size={9} className="opacity-65 group-hover:opacity-100" aria-hidden />
        </button>
      ))}
      <button
        type="button"
        className={`btn btn-sm ${addButtonClassName}`.trim()}
        onClick={onAdd}
        title="Add condition"
      >
        <Plus size={11} aria-hidden />
        <span>Cond</span>
      </button>
    </div>
  );
}
