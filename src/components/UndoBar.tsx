import { Undo2 } from 'lucide-react';
import { useStore } from '../store';

/** Floating bar showing the top of the undo stack — instant table insurance. */
export function UndoBar() {
  const stack = useStore((s) => s.undoStack);
  const undoLast = useStore((s) => s.undoLast);
  const shared = useStore((s) => s.settings.sharedScreen);

  if (shared || stack.length === 0) return null;

  const top = stack[stack.length - 1]!;
  const verb =
    top.kind === 'damage' ? 'damage' : top.kind === 'heal' ? 'heal' : 'temp HP';

  return (
    <div className="pointer-events-none fixed bottom-4 left-1/2 z-40 -translate-x-1/2">
      <div className="pointer-events-auto toast-in card flex items-center gap-3 border-accent/40 px-3.5 py-2 text-xs shadow-2xl">
        <span className="text-muted">
          Undo {verb} on <span className="font-medium text-text">{top.name}</span>
          {stack.length > 1 ? (
            <span className="text-muted"> · {stack.length} deep</span>
          ) : null}
        </span>
        <button type="button" className="btn btn-sm btn-accent" onClick={undoLast}>
          <Undo2 size={12} aria-hidden />
          <span>Undo</span>
          <kbd className="ml-0.5 rounded bg-black/15 px-1 py-0.5 font-mono-stats text-[10px] leading-none">
            Ctrl+Z
          </kbd>
        </button>
      </div>
    </div>
  );
}
