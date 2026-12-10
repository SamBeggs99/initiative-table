import {
  Component,
  isValidElement,
  Suspense,
  type ErrorInfo,
  type ReactNode,
} from 'react';
import { retryFailedChunks } from '../../lib/lazy-retry';
import { flushSaves } from '../../lib/save-flush';

/**
 * Wrapper for the heavy, modal-gated surfaces — creature and spell editors, the
 * encounter library, the first-run wizard, campaign settings. None of them are
 * on screen when the app boots, but as static imports they all rode in the entry
 * chunk, so a DM waiting to see round 1 was downloading the level-up form.
 *
 * The fallback is deliberately quiet: these open on a click, the chunk is small
 * and same-origin, and a spinner that flashes for 30 ms reads as a glitch.
 */
export function LazyOverlay({ children }: { children: ReactNode }) {
  return (
    <OverlayBoundary onClose={closerOf(children)}>
      <Suspense
        fallback={
          <div
            className="fixed inset-0 z-50 bg-black/40"
            role="presentation"
            aria-busy="true"
          />
        }
      >
        {children}
      </Suspense>
    </OverlayBoundary>
  );
}

/** The overlay's own close handler, so the error card can close it too. */
function closerOf(children: ReactNode): (() => void) | undefined {
  if (!isValidElement<{ onClose?: unknown; onCancel?: unknown }>(children)) return;
  const { onClose, onCancel } = children.props;
  if (typeof onClose === 'function') return onClose as () => void;
  if (typeof onCancel === 'function') return onCancel as () => void;
  return undefined;
}

/**
 * Before this, nothing sat between a lazy overlay and the table-level
 * boundary, so a chunk that failed to load (offline, or a deploy that removed
 * the old hashed file) replaced the whole table — the fight included — with
 * the crash screen. Now the failure stays inside the overlay: a small card
 * with Try again and Close, and the tape underneath keeps working.
 */
class OverlayBoundary extends Component<
  { children: ReactNode; onClose?: () => void },
  { error: Error | null; dismissed: boolean; retries: number }
> {
  state = { error: null as Error | null, dismissed: false, retries: 0 };

  static getDerivedStateFromError(error: Error) {
    return { error, dismissed: false };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Overlay failed to load', error, info.componentStack);
  }

  private retry = () => {
    retryFailedChunks();
    this.setState((s) => ({ error: null, retries: s.retries + 1 }));
  };

  /*
   * Chromium remembers a failed module fetch for the life of the page, so
   * once a chunk has failed, importing it again fails without asking the
   * network. A retry still helps where that is not so; after one has failed,
   * the way that always works is a reload. Saves are batched, so write them
   * first: nothing from the fight is lost.
   */
  private reload = () => {
    flushSaves();
    window.location.reload();
  };

  private close = () => {
    if (this.props.onClose) this.props.onClose();
    else this.setState({ dismissed: true });
  };

  render() {
    const { error, dismissed, retries } = this.state;
    if (!error) return this.props.children;
    if (dismissed) return null;
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="overlay-error-title"
        aria-describedby="overlay-error-body"
        onKeyDown={(e) => {
          if (e.key === 'Escape') this.close();
        }}
      >
        <div className="card max-w-sm p-4 shadow-2xl">
          <h2 id="overlay-error-title" className="font-semibold text-text">
            This panel didn’t load
          </h2>
          <p id="overlay-error-body" className="mt-1 text-sm text-muted">
            {offline
              ? 'You look to be offline. The fight is safe; try again once you’re connected.'
              : retries > 0
                ? 'It failed again. Reloading the app fetches it fresh; the fight is saved first.'
                : 'Part of the app failed to download. The fight is safe; try again.'}
          </p>
          <div className="mt-3 flex justify-end gap-2">
            <button type="button" className="btn btn-sm btn-ghost" onClick={this.close}>
              Close
            </button>
            {retries > 0 && !offline ? (
              // eslint-disable-next-line jsx-a11y/no-autofocus
              <button type="button" className="btn btn-sm btn-primary" autoFocus onClick={this.reload}>
                Reload app
              </button>
            ) : (
              // eslint-disable-next-line jsx-a11y/no-autofocus
              <button type="button" className="btn btn-sm btn-primary" autoFocus onClick={this.retry}>
                Try again
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }
}
