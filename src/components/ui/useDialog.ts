import {
  useCallback,
  useEffect,
  useRef,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
} from 'react';

const FOCUSABLE =
  'a[href],button:not([disabled]),textarea:not([disabled]),input:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])';

/**
 * Open dialogs, innermost last. Escape belongs to the top one only: every
 * dialog listens on window, and stopPropagation does not stop sibling
 * listeners on the same target, so a confirm stacked on a dialog used to
 * close both at once.
 */
const openStack: symbol[] = [];

/** True while any dialog using this hook (Modal included) is open. */
export function anyDialogOpen(): boolean {
  return openStack.length > 0;
}

/**
 * Everything that makes an overlay behave like a dialog, for the ones that
 * draw their own frame rather than using <Modal>:
 *
 *   - focus moves inside on open (initialFocusRef, else the first control),
 *   - Tab and Shift+Tab cycle inside it,
 *   - Escape runs `onEscape` (default `onClose`), but only for the topmost
 *     dialog, so a confirm on top of an editor closes alone,
 *   - focus returns to whatever opened it when it closes.
 *
 * Spread the returned props on the element that contains the dialog's
 * controls. `active: false` keeps an always-mounted overlay (the command
 * palette) out of the stack while it is hidden.
 */
export function useDialog({
  onClose,
  onEscape,
  initialFocusRef,
  active = true,
}: {
  onClose: () => void;
  onEscape?: () => void;
  initialFocusRef?: RefObject<HTMLElement | null>;
  active?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const stackId = useRef(Symbol('dialog'));
  const escapeRef = useRef(onEscape ?? onClose);
  useEffect(() => {
    escapeRef.current = onEscape ?? onClose;
  }, [onEscape, onClose]);

  useEffect(() => {
    if (!active) return;
    const id = stackId.current;
    const opener = document.activeElement as HTMLElement | null;
    openStack.push(id);

    // After paint, so children that mount their own inputs exist by then.
    const t = window.setTimeout(() => {
      const root = ref.current;
      if (!root || root.contains(document.activeElement)) return;
      const target =
        initialFocusRef?.current ?? root.querySelector<HTMLElement>(FOCUSABLE);
      (target ?? root).focus();
    }, 0);

    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (openStack[openStack.length - 1] !== id) return;
      e.preventDefault();
      e.stopPropagation();
      escapeRef.current();
    };
    window.addEventListener('keydown', onKey, true);

    return () => {
      window.clearTimeout(t);
      window.removeEventListener('keydown', onKey, true);
      const i = openStack.lastIndexOf(id);
      if (i >= 0) openStack.splice(i, 1);
      if (opener?.isConnected) opener.focus?.();
    };
  }, [active, initialFocusRef]);

  const onKeyDown = useCallback((e: ReactKeyboardEvent<HTMLElement>) => {
    if (e.key !== 'Tab' || !ref.current) return;
    const nodes = [...ref.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
      (el) => el.tabIndex !== -1 && el.offsetParent !== null,
    );
    if (nodes.length === 0) return;
    const first = nodes[0]!;
    const last = nodes[nodes.length - 1]!;
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }, []);

  return { ref, onKeyDown, tabIndex: -1 } as const;
}
