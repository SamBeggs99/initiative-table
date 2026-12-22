import {
  adoptingOtherTabSave,
  applyPersistSlice,
  currentEditSeq,
  getPersistSlice,
  persistChanged,
  useStore,
  waitForPersistHydration,
} from '../../store';
import { isCloudBlobEmpty, type UserBlobPayload, type UserBlobRow } from './blob-shape';
import { fetchUserBlob, saveUserBlob } from './blobs';
import { getSupabase } from './client';
import { onCloudDirty, onCloudFlushRequest } from './dirty';
import { decideSync } from './merge';
import { setCloudStatus } from './status';
import { withTimeout } from './timeout';
import {
  readHomebrewCreatures,
  readHomebrewSpells,
  replaceHomebrewCreatures,
  replaceHomebrewSpells,
} from './homebrew';
import { applyPortraitPayload, buildPortraitPayload } from './portraits';

/**
 * Campaign edits are already durable in localStorage the instant they happen,
 * so the cloud copy does not need per-keystroke fidelity. What it needs is to
 * be current at the moments that matter, which `flushCloudNow` covers.
 */
const DEBOUNCE_MS = 3000;

let runId = 0;
let hydrated = false;
let pushing = false;
let dirtyDuringPush = false;
/** The push currently in flight, so a caller that needs certainty can wait. */
let inflightPush: Promise<void> | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let unsubStore: (() => void) | null = null;
let unsubDirty: (() => void) | null = null;
let unsubOnline: (() => void) | null = null;
let unsubFlush: (() => void) | null = null;
let unsubHidden: (() => void) | null = null;

/**
 * Set while a push found that another device saved since this one last synced
 * and the DM has not yet picked a copy. Pushing is held until they do: the only
 * push that could succeed would be one that overwrites the other device.
 */
let conflictPending = false;

type ConflictListener = (conflict: CloudConflict) => void;
const conflictListeners = new Set<ConflictListener>();

/**
 * Hear about a conflict found by a push after sign-in — the laptop saved while
 * the tablet sat open, and the tablet's next push was refused. The sign-in
 * check returns its conflict from `startCloudSync` instead.
 */
export function onCloudConflict(listener: ConflictListener): () => void {
  conflictListeners.add(listener);
  return () => {
    conflictListeners.delete(listener);
  };
}

export const STALE_PUSH_MESSAGE =
  'Another device saved newer changes — choose which copy to keep';

/** Thrown to a caller that needs certainty (sign-out) when a push was refused. */
export class StaleCloudWriteError extends Error {
  constructor() {
    super(STALE_PUSH_MESSAGE);
    this.name = 'StaleCloudWriteError';
  }
}

/** True while a refused push is waiting on the DM's choice. */
export function cloudConflictPending(): boolean {
  return conflictPending;
}

/**
 * Homebrew lives in Dexie, so building a payload used to mean two full table
 * reads — on every debounced push, i.e. continuously through a fight, to send
 * one changed HP value. Cache it and let `onCloudDirty` (which homebrew
 * mutators already call) be the only thing that invalidates.
 */
let homebrewCache: {
  creatures: UserBlobPayload['homebrew_creatures'];
  spells: UserBlobPayload['homebrew_spells'];
} | null = null;

/**
 * Portraits are the same problem an order of magnitude larger: base64 art that
 * changes about once a session, in a payload that is otherwise rebuilt every
 * few seconds during a fight. Cached behind the same signal.
 */
let portraitCache: UserBlobPayload['portraits'] | null = null;

function invalidatePayloadCaches(): void {
  homebrewCache = null;
  portraitCache = null;
}

async function readHomebrew(): Promise<NonNullable<typeof homebrewCache>> {
  if (homebrewCache) return homebrewCache;
  const [creatures, spells] = await Promise.all([
    readHomebrewCreatures(),
    readHomebrewSpells(),
  ]);
  homebrewCache = { creatures, spells };
  return homebrewCache;
}

async function readPortraits(): Promise<UserBlobPayload['portraits']> {
  portraitCache ??= await buildPortraitPayload();
  return portraitCache;
}

async function buildPayload(): Promise<UserBlobPayload> {
  const [homebrew, portraits] = await Promise.all([
    readHomebrew(),
    readPortraits(),
  ]);
  return {
    store: getPersistSlice(useStore.getState()),
    homebrew_creatures: homebrew.creatures,
    homebrew_spells: homebrew.spells,
    portraits,
  };
}

function localIsEmpty(): boolean {
  const s = useStore.getState();
  return s.campaigns.length === 0 && s.encounters.length === 0;
}

export function scheduleCloudPush(): void {
  if (!hydrated || conflictPending) return;
  if (timer != null) clearTimeout(timer);
  setCloudStatus('saving');
  timer = setTimeout(() => {
    timer = null;
    void pushCloudNow();
  }, DEBOUNCE_MS);
}

/**
 * Push immediately, skipping the debounce. Called at the points where losing the
 * last few seconds would actually cost the DM something: tab hidden, network
 * back, and the end of a fight or session.
 *
 * `awaitCompletion` returns a promise that rejects if the push failed, which
 * sign-out needs — it clears the device afterwards and must not do that on the
 * strength of a push that never landed.
 */
export function flushCloudNow(opts?: {
  awaitCompletion?: boolean;
}): Promise<void> {
  if (timer != null) {
    clearTimeout(timer);
    timer = null;
  }
  if (!hydrated) {
    // Nothing was pushed. A caller that must know (sign-out) has to hear that,
    // not a resolved promise it would read as "saved".
    return opts?.awaitCompletion
      ? Promise.reject(new Error('Cloud sync has not started on this device'))
      : Promise.resolve();
  }
  // A push that must be certain (sign-out) is built fresh: the homebrew and
  // portrait caches can miss a change that never sent a dirty notice.
  if (opts?.awaitCompletion) invalidatePayloadCaches();
  const run = pushCloudNow({ rethrow: opts?.awaitCompletion });
  if (!opts?.awaitCompletion) {
    void run.catch(() => {});
    return Promise.resolve();
  }
  return run;
}

export async function pushCloudNow(opts?: {
  /** Surface the failure instead of only logging it (used by sign-out). */
  rethrow?: boolean;
}): Promise<void> {
  const rethrow = opts?.rethrow === true;
  const nothingPushed = (why: string) => {
    if (rethrow) throw new Error(why);
  };
  if (!hydrated) return nothingPushed('Cloud sync has not started on this device');
  if (conflictPending) {
    if (rethrow) throw new StaleCloudWriteError();
    return;
  }
  if (pushing) {
    dirtyDuringPush = true;
    if (!rethrow) return;
    /*
     * A caller that needs certainty cannot borrow the in-flight push: it may
     * fail quietly (it was not asked to rethrow), and it was built before the
     * edits that arrived while it ran. Wait it out, then push for ourselves.
     */
    await inflightPush?.catch(() => {});
    return pushCloudNow(opts);
  }
  const client = getSupabase();
  if (!client) return nothingPushed('Cloud is not configured');

  // Claim the slot before the first await, so a timer push and a tab-hidden
  // flush arriving together cannot both get past the `pushing` check.
  pushing = true;
  const id = runId;
  const run = (async () => {
    try {
      const {
        data: { session },
      } = await client.auth.getSession();
      if (!session) return nothingPushed('Not signed in');
      setCloudStatus('saving');
      const userId = session.user.id;
      // Conditional on the last stamp this device saw: if another device has
      // saved since, nothing is written and the DM is asked instead.
      const baseline = useStore.getState().cloudMeta.lastSyncedAt;
      if (!(await pushPayload(userId, baseline))) {
        const conflict = await conflictAfterStalePush(userId, id);
        if (conflict) {
          if (id === runId) {
            conflictPending = true;
            if (timer != null) {
              clearTimeout(timer);
              timer = null;
            }
            setCloudStatus('error', { error: STALE_PUSH_MESSAGE });
            for (const listener of conflictListeners) listener(conflict);
          }
          throw new StaleCloudWriteError();
        }
      }
      setCloudStatus('saved', { ok: true });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn('Cloud save failed', message);
      setCloudStatus(
        navigator.onLine === false && !(err instanceof StaleCloudWriteError)
          ? 'offline'
          : 'error',
        { error: message },
      );
      if (opts?.rethrow) throw err;
    } finally {
      pushing = false;
      inflightPush = null;
      if (dirtyDuringPush) {
        dirtyDuringPush = false;
        scheduleCloudPush();
      }
    }
  })();
  inflightPush = run;
  return run;
}

/** Replace local state with the cloud row and take its stamp as the baseline. */
async function pullRemote(row: UserBlobRow): Promise<void> {
  applyPersistSlice(
    {
      campaigns: row.store?.campaigns ?? [],
      activeCampaignId: row.store?.activeCampaignId ?? null,
      encounters: row.store?.encounters ?? [],
      combatByCampaign: row.store?.combatByCampaign ?? {},
      settings: row.store?.settings ?? useStore.getState().settings,
    },
    row.updated_at ?? null,
  );
  await withTimeout(
    replaceHomebrewCreatures(
      Array.isArray(row.homebrew_creatures) ? row.homebrew_creatures : [],
    ),
    'homebrew creatures',
  );
  await withTimeout(
    replaceHomebrewSpells(
      Array.isArray(row.homebrew_spells) ? row.homebrew_spells : [],
    ),
    'homebrew spells',
  );
  // Portraits before anything renders, so a pulled sheet shows its face rather
  // than an empty frame that fills in a moment later.
  await withTimeout(applyPortraitPayload(row.portraits), 'portraits', 20_000);
  invalidatePayloadCaches();
}

/**
 * Build the payload and save it only if the cloud row is still at `expected`.
 * True when it landed (and the server's stamp is now the baseline); false when
 * the row had moved and nothing was written.
 */
async function pushPayload(
  userId: string,
  expected: string | null,
): Promise<boolean> {
  const seq = currentEditSeq();
  const payload = await buildPayload();
  const result = await saveUserBlob(userId, payload, expected);
  if (!result) throw new Error('Cloud is not configured');
  if (result.kind === 'stale') return false;
  useStore.getState().markCloudSynced(result.updatedAt, seq);
  return true;
}

/**
 * A push was refused because the row moved. Read what is there now: if it
 * holds nothing worth protecting (deleted, or emptied), save over it after all
 * — the same call `decideSync` makes at sign-in. Otherwise this is a real fork
 * and the DM gets the conflict dialog. Null means the retry landed.
 */
async function conflictAfterStalePush(
  userId: string,
  id: number,
): Promise<CloudConflict | null> {
  let row = await fetchUserBlob(userId);
  if (isCloudBlobEmpty(row)) {
    if (await pushPayload(userId, row?.updated_at ?? null)) return null;
    row = await fetchUserBlob(userId);
  }
  if (!row) throw new Error('The cloud copy changed while saving; try again');
  return buildConflict(userId, row, () => finishConflict(id));
}

/** Both conflict branches end here: resume normal pushing. */
function finishConflict(id: number): void {
  if (id !== runId) return;
  conflictPending = false;
  if (!hydrated) {
    hydrated = true;
    listen();
  }
  setCloudStatus('saved', { ok: true });
  // Edits made since the chosen copy landed still need to go up.
  if (useStore.getState().cloudMeta.dirtySince != null) scheduleCloudPush();
}

function buildConflict(
  userId: string,
  row: UserBlobRow,
  finish: () => void,
): CloudConflict {
  // The stamp "Keep this device" may overwrite. Moves forward if the cloud
  // changes again while the dialog is open, so a second click is informed.
  let expected: string | null = row.updated_at ?? null;
  return {
    localDirtySince: useStore.getState().cloudMeta.dirtySince ?? Date.now(),
    remoteUpdatedAt: row.updated_at ?? null,
    localCampaignCount: useStore.getState().campaigns.length,
    remoteCampaignCount: Array.isArray(row.store?.campaigns)
      ? row.store.campaigns.length
      : 0,
    keepLocal: async () => {
      if (await pushPayload(userId, expected)) {
        finish();
        return;
      }
      const fresh = await fetchUserBlob(userId);
      expected = fresh?.updated_at ?? null;
      const campaigns = Array.isArray(fresh?.store?.campaigns)
        ? fresh.store.campaigns.length
        : 0;
      throw new Error(
        `The cloud copy changed again while you were choosing (it now has ${campaigns} ` +
          `campaign${campaigns === 1 ? '' : 's'}). Choose again: keeping this device ` +
          'will overwrite that newest copy.',
      );
    },
    useRemote: async () => {
      // The newest cloud copy, not the one the dialog opened with.
      const fresh = (await fetchUserBlob(userId)) ?? row;
      await pullRemote(fresh);
      finish();
    },
  };
}

/** A fork the DM has to resolve. Both branches finish the sync when chosen. */
export interface CloudConflict {
  /** When this device's first unpushed change landed. */
  localDirtySince: number;
  /** When the cloud copy was last written, by whatever device. */
  remoteUpdatedAt: string | null;
  localCampaignCount: number;
  remoteCampaignCount: number;
  /** Overwrite the cloud with this device. */
  keepLocal: () => Promise<void>;
  /** Discard this device's unpushed work and take the cloud copy. */
  useRemote: () => Promise<void>;
}

export type CloudSyncOutcome =
  | { kind: 'uploaded' }
  | { kind: 'hydrated' }
  | { kind: 'in-step' }
  | { kind: 'offline' }
  | { kind: 'conflict'; conflict: CloudConflict };

export async function startCloudSync(): Promise<CloudSyncOutcome> {
  const id = ++runId;
  clearListeners();
  await waitForPersistHydration();
  if (id !== runId) return { kind: 'offline' };

  const client = getSupabase();
  if (!client) {
    setCloudStatus('disabled');
    return { kind: 'offline' };
  }

  setCloudStatus('syncing');
  let session: { user: { id: string } } | null = null;
  try {
    const result = await withTimeout(client.auth.getSession(), 'auth session', 8000);
    session = result.data.session;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn('Cloud session read failed', message);
    setCloudStatus('offline', { error: message });
    return { kind: 'offline' };
  }
  if (!session || id !== runId) {
    setCloudStatus('offline');
    return { kind: 'offline' };
  }
  const userId = session.user.id;

  try {
    const row = await fetchUserBlob(userId);
    if (id !== runId) return { kind: 'offline' };

    const { cloudMeta } = useStore.getState();
    const decision = decideSync({
      localDirtySince: cloudMeta.dirtySince,
      lastSyncedAt: cloudMeta.lastSyncedAt,
      remoteUpdatedAt: row?.updated_at ?? null,
      remoteEmpty: isCloudBlobEmpty(row),
      localEmpty: localIsEmpty(),
    });

    // A conflict must not start the push listener — that would race the DM's
    // answer and overwrite the cloud before they picked a side.
    if (decision.kind === 'conflict' && row) {
      setCloudStatus('syncing');
      return {
        kind: 'conflict',
        conflict: buildConflict(userId, row, () => finishConflict(id)),
      };
    }

    if (decision.kind === 'pull' && row) {
      await pullRemote(row);
      if (id !== runId) return { kind: 'offline' };
      hydrated = true;
      listen();
      setCloudStatus('saved', { ok: true });
      return { kind: 'hydrated' };
    }

    if (decision.kind === 'push') {
      // Conditional on the row just read: another device can still land a
      // save between that read and this write.
      if (!(await pushPayload(userId, row?.updated_at ?? null))) {
        const conflict = await conflictAfterStalePush(userId, id);
        if (id !== runId) return { kind: 'offline' };
        if (conflict) {
          setCloudStatus('syncing');
          return { kind: 'conflict', conflict };
        }
      }
      if (id !== runId) return { kind: 'offline' };
      hydrated = true;
      listen();
      setCloudStatus('saved', { ok: true });
      return { kind: 'uploaded' };
    }

    hydrated = true;
    listen();
    setCloudStatus('saved', { ok: true });
    return { kind: 'in-step' };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn('Cloud load failed; using local cache', message);
    if (id !== runId) return { kind: 'offline' };
    // Local state is untouched and still authoritative. Listen anyway so work
    // done now reaches the cloud once the network comes back.
    hydrated = true;
    listen();
    setCloudStatus('offline', { error: message });
    return { kind: 'offline' };
  }
}

function listen(): void {
  unsubStore = useStore.subscribe((state, prev) => {
    // A save adopted from another tab is that tab's to push, not ours.
    if (adoptingOtherTabSave()) return;
    if (persistChanged(state, prev)) scheduleCloudPush();
  });
  unsubDirty = onCloudDirty(() => {
    invalidatePayloadCaches();
    scheduleCloudPush();
  });

  unsubFlush = onCloudFlushRequest(() => void flushCloudNow());

  const onOnline = () => void flushCloudNow();
  const onHidden = () => {
    if (document.visibilityState === 'hidden') void flushCloudNow();
  };
  window.addEventListener('online', onOnline);
  document.addEventListener('visibilitychange', onHidden);
  unsubOnline = () => window.removeEventListener('online', onOnline);
  unsubHidden = () => document.removeEventListener('visibilitychange', onHidden);
}

function clearListeners(): void {
  hydrated = false;
  conflictPending = false;
  pushing = false;
  dirtyDuringPush = false;
  inflightPush = null;
  invalidatePayloadCaches();
  if (timer != null) {
    clearTimeout(timer);
    timer = null;
  }
  unsubStore?.();
  unsubStore = null;
  unsubDirty?.();
  unsubDirty = null;
  unsubOnline?.();
  unsubOnline = null;
  unsubFlush?.();
  unsubFlush = null;
  unsubHidden?.();
  unsubHidden = null;
}

export function stopCloudSync(): void {
  runId += 1;
  clearListeners();
  setCloudStatus('disabled');
}
