import { useId, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { useDialog } from './useDialog';

/**
 * Keyboard-tight overlay: Esc closes (the topmost dialog only), Tab cycles
 * inside, focus returns to the opener on unmount. Backdrop click cancels.
 */
export function Modal({
  title,
  children,
  footer,
  onClose,
  size = 'md',
  variant = 'default',
  initialFocusRef,
}: {
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  onClose: () => void;
  size?: 'sm' | 'md' | 'lg';
  /** 'glass' gives the panel a frosted, translucent liquid-glass surface. */
  variant?: 'default' | 'glass';
  initialFocusRef?: React.RefObject<HTMLElement | null>;
}) {
  const titleId = useId();
  const dialog = useDialog({ onClose, initialFocusRef });

  const width =
    size === 'sm' ? 'max-w-sm' : size === 'lg' ? 'max-w-2xl' : 'max-w-lg';

  return (
    <div
      className={`modal-backdrop-in fixed inset-0 z-50 flex items-start justify-center overflow-auto p-4 ${
        variant === 'glass'
          ? 'bg-black/50 backdrop-blur-[2px]'
          : 'bg-black/70 backdrop-blur-sm'
      }`}
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        {...dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`modal-panel-in my-8 w-full ${width} outline-none ${
          variant === 'glass' ? 'modal-glass' : 'card shadow-2xl'
        }`}
      >
        <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
          <h2 id={titleId} className="sheet-title text-lg leading-tight">
            {title}
          </h2>
          <button
            type="button"
            className="btn btn-ghost btn-sm text-muted hover:text-text"
            onClick={onClose}
            aria-label="Close"
            title="Close (Esc)"
          >
            <X size={15} aria-hidden />
          </button>
        </div>
        <div className="px-4 py-3.5">{children}</div>
        {footer && (
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border px-4 py-3">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
