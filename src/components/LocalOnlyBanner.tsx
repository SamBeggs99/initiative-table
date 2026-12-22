import { useCloudAuth } from '../lib/cloud/auth-context';

/**
 * Only warns when a real cloud sync connection dropped mid-session.
 * Stays quiet in guest/local preview mode so the header stays clean.
 */
export function LocalOnlyBanner() {
  const { localOnly, authReachable } = useCloudAuth();
  if (!localOnly || authReachable) return null;

  return (
    <div
      className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-amber/45 bg-amber/10 px-3 py-1.5 text-xs sm:px-4"
      role="status"
    >
      <span className="font-semibold text-amber">Offline</span>
      <span className="min-w-0 flex-1 text-text">
        Saving to this device only. Reconnect when ready to sync with your account.
      </span>
      <button
        type="button"
        className="btn btn-sm btn-ghost shrink-0"
        onClick={() => window.location.reload()}
        title="Reload and try reaching your account again"
      >
        Retry sync
      </button>
    </div>
  );
}
