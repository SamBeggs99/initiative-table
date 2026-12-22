import { X } from 'lucide-react';
import { useStore } from '../store';

export function ToastHost() {
  const toasts = useStore((s) => s.toasts);
  const dismissToast = useStore((s) => s.dismissToast);

  if (toasts.length === 0) return null;

  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-72 flex-col gap-2">
      {toasts.map((t) => (
        <div
          key={t.id}
          className="toast-in card pointer-events-auto border-accent/40 px-3.5 py-2.5 text-xs shadow-2xl"
          role="status"
        >
          <div className="flex items-start justify-between gap-2.5">
            <p className="min-w-0 leading-relaxed text-text">{t.message}</p>
            <button
              type="button"
              className="mt-0.5 shrink-0 rounded p-0.5 text-muted transition-colors hover:bg-panel-2 hover:text-text"
              onClick={() => dismissToast(t.id)}
              aria-label="Dismiss"
            >
              <X size={13} aria-hidden />
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
