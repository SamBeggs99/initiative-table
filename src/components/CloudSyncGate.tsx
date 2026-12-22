import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useCloudAuth } from '../lib/cloud/auth-context';
import { BootScreen } from './LoginScreen';
import { ToastHost } from './ToastHost';
import { CloudConflictDialog } from './CloudConflictDialog';
import {
  onCloudConflict,
  startCloudSync,
  stopCloudSync,
  type CloudConflict,
} from '../lib/cloud/sync';
import { useStore } from '../store';
import { migrateInlinePortraits } from '../lib/portrait-migrate';

export function CloudSyncGate({ children }: { children: ReactNode }) {
  const { configured, session } = useCloudAuth();
  const userId = session?.user.id;
  const syncKey = configured && userId ? userId : null;
  const [settledKey, setSettledKey] = useState<string | null>(null);
  const [conflictState, setConflictState] = useState<{
    key: string | null;
    conflict: CloudConflict | null;
  }>({ key: null, conflict: null });

  const ready = !syncKey || settledKey === syncKey;
  const conflict =
    syncKey && conflictState.key === syncKey ? conflictState.conflict : null;

  useEffect(() => {
    if (!syncKey) {
      stopCloudSync();
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const result = await startCloudSync();
        if (cancelled) return;
        const pushToast = useStore.getState().pushToast;
        if (result.kind === 'conflict') {
          setConflictState({ key: syncKey, conflict: result.conflict });
        } else if (
          result.kind === 'uploaded' &&
          useStore.getState().campaigns.length > 0
        ) {
          pushToast('Saved this device’s campaigns to your account');
        } else if (result.kind === 'hydrated') {
          pushToast('Loaded your campaigns from the cloud');
        } else if (result.kind === 'offline') {
          pushToast('Working offline — this device is still saving locally');
        }
        /*
         * After the sync decision, so a pulled-down campaign from a device
         * that has not updated yet gets migrated too. Content-addressed, so
         * re-running is a no-op rather than a duplicate.
         */
        await migrateInlinePortraits().catch((err) => {
          console.warn(
            'Portrait migration failed; inline portraits still render',
            err instanceof Error ? err.message : err,
          );
        });
      } catch (err) {
        console.warn(
          'Cloud sync failed',
          err instanceof Error ? err.message : err,
        );
      } finally {
        if (!cancelled) setSettledKey(syncKey);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [syncKey]);

  /*
   * A push refused mid-session — another device saved while this one sat open
   * — raises the same dialog as the sign-in check. Without this the refused
   * push would only show as a red pill while the DM kept editing a copy that
   * can no longer reach the cloud.
   */
  useEffect(
    () =>
      onCloudConflict((next) =>
        setConflictState({ key: syncKey, conflict: next }),
      ),
    [syncKey],
  );

  const onResolved = useCallback(
    () => setConflictState({ key: null, conflict: null }),
    [],
  );

  if (!ready) {
    return (
      <>
        <BootScreen message="Loading your table…" />
        <ToastHost />
      </>
    );
  }

  // The app renders behind the dialog so the DM can see which copy is on screen
  // while deciding, but the dialog has no dismiss path until they pick.
  return (
    <>
      {children}
      {conflict && (
        <CloudConflictDialog conflict={conflict} onResolved={onResolved} />
      )}
    </>
  );
}
