import { useEffect, useState } from 'react';
import { Cloud, CloudAlert, CloudOff, RefreshCw } from 'lucide-react';
import {
  getCloudStatus,
  subscribeCloudStatus,
  type CloudStatusState,
} from '../lib/cloud/status';
import { flushCloudNow } from '../lib/cloud/sync';

const LABEL: Record<CloudStatusState['status'], string> = {
  disabled: '',
  syncing: 'Syncing',
  saving: 'Saving',
  saved: 'Saved',
  offline: 'Offline',
  error: 'Not saved',
};

const TONE: Record<CloudStatusState['status'], string> = {
  disabled: '',
  syncing: 'text-muted',
  saving: 'text-muted',
  saved: 'text-heal',
  offline: 'text-amber',
  error: 'text-damage',
};

function agoLabel(at: number | null): string {
  if (at == null) return 'never';
  const secs = Math.round((Date.now() - at) / 1000);
  if (secs < 10) return 'just now';
  if (secs < 90) return `${secs}s ago`;
  const mins = Math.round(secs / 60);
  if (mins < 90) return `${mins}m ago`;
  return `${Math.round(mins / 60)}h ago`;
}

/**
 * Cloud save health in the header — quiet when healthy, clickable to retry on error.
 */
export function CloudStatusPill() {
  const [state, setState] = useState<CloudStatusState>(getCloudStatus);

  useEffect(() => subscribeCloudStatus(setState), []);

  if (state.status === 'disabled') return null;

  const failing = state.status === 'error' || state.status === 'offline';
  const busy = state.status === 'syncing' || state.status === 'saving';
  const label = LABEL[state.status];
  const title = failing
    ? `${state.error ?? 'Cloud save is failing'} — last cloud save ${agoLabel(
        state.lastOkAt,
      )}. Your table is still saved on this device. Click to retry.`
    : `Last cloud save ${agoLabel(state.lastOkAt)}`;

  const Icon =
    state.status === 'error'
      ? CloudAlert
      : state.status === 'offline'
        ? CloudOff
        : busy
          ? RefreshCw
          : Cloud;

  return (
    <button
      type="button"
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
        TONE[state.status]
      } ${
        failing
          ? 'cursor-pointer border-damage/50 bg-damage/10 hover:bg-damage/15'
          : 'border-transparent bg-transparent'
      }`}
      title={title}
      onClick={failing ? () => flushCloudNow() : undefined}
      aria-live="polite"
    >
      <Icon
        size={13}
        className={busy ? 'animate-spin' : undefined}
        aria-hidden
      />
      <span className="hidden sm:inline">{label}</span>
    </button>
  );
}
