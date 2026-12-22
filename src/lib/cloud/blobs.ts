import { getSupabase } from './client';
import type { UserBlobPayload, UserBlobRow } from './blob-shape';
import { withTimeout } from './timeout';

const BASE_COLUMNS = 'user_id, store, homebrew_creatures, homebrew_spells, updated_at';
const WITH_PORTRAITS = `${BASE_COLUMNS}, portraits`;

/**
 * `portraits` was added to `user_blobs` after the first release. A project that
 * has not run the `alter table` in supabase/schema.sql would otherwise fail
 * every read and write with an undefined-column error, taking the whole sync
 * down rather than just the portraits — so probe once and fall back.
 */
let portraitColumn: 'unknown' | 'present' | 'absent' = 'unknown';

function isMissingPortraitColumn(error: {
  code?: string;
  message?: string;
}): boolean {
  if (error.code === '42703') return true;
  return /portraits/i.test(error.message ?? '') &&
    /does not exist|could not find|unknown/i.test(error.message ?? '');
}

function noteMissingColumn(): void {
  if (portraitColumn !== 'absent') {
    portraitColumn = 'absent';
    console.warn(
      'The user_blobs table has no `portraits` column, so portraits will not ' +
        'sync. Run the alter statement in supabase/schema.sql to enable it.',
    );
  }
}

export async function fetchUserBlob(userId: string): Promise<UserBlobRow | null> {
  const client = getSupabase();
  if (!client) return null;

  const read = (columns: string) =>
    withTimeout(
      client.from('user_blobs').select(columns).eq('user_id', userId).maybeSingle(),
      'cloud fetch',
    );

  if (portraitColumn !== 'absent') {
    const { data, error } = await read(WITH_PORTRAITS);
    if (!error) {
      portraitColumn = 'present';
      return data ? (data as unknown as UserBlobRow) : null;
    }
    if (!isMissingPortraitColumn(error)) throw new Error(error.message);
    noteMissingColumn();
  }

  const { data, error } = await read(BASE_COLUMNS);
  if (error) throw new Error(error.message);
  return data ? (data as unknown as UserBlobRow) : null;
}

/** What a conditional save did. */
export type SaveBlobResult =
  /** The row now holds this payload; `updatedAt` is the server's stamp. */
  | { kind: 'saved'; updatedAt: string }
  /**
   * Nothing was written: the cloud row is no longer at `expectedUpdatedAt`, so
   * another device (or tab) saved since this one last synced. The caller must
   * not treat its work as saved — it has to ask the DM which copy survives.
   */
  | { kind: 'stale' };

/** Postgres unique violation: the insert lost a race to another device's insert. */
const UNIQUE_VIOLATION = '23505';

/**
 * A stamp strictly after the baseline. Only matters before the server trigger
 * in supabase/schema.sql is installed (afterwards Postgres stamps `now()` and
 * ignores this): if a device's clock runs behind, or two saves land in one
 * millisecond, a stamp equal to the baseline would let the next stale write
 * from another device match `updated_at = baseline` and overwrite us.
 */
export function nextStamp(baseline: string | null, now = Date.now()): string {
  const floor = baseline == null ? Number.NaN : Date.parse(baseline);
  const at = Number.isNaN(floor) ? now : Math.max(now, floor + 1);
  return new Date(at).toISOString();
}

/**
 * Save the blob only if the cloud row is still where this device last left it.
 *
 * This used to be an unconditional upsert, so with a laptop and a tablet both
 * open, the tablet's next debounced push replaced the whole row — every
 * campaign the laptop had just saved — with its older copy, silently. Now:
 *
 * - `expectedUpdatedAt` null (this device has never synced, or saw no row):
 *   insert. If a row already exists the insert fails and the result is stale.
 * - otherwise: `update … where user_id = me and updated_at = expected`. Zero
 *   rows back means the row moved (or vanished) and the result is stale.
 *
 * The returned stamp is the one the server stored, read back with the write,
 * so the next comparison is against Postgres's own value rather than this
 * device's clock.
 */
export async function saveUserBlob(
  userId: string,
  payload: UserBlobPayload,
  expectedUpdatedAt: string | null,
): Promise<SaveBlobResult | null> {
  const client = getSupabase();
  if (!client) return null;

  const base = {
    store: payload.store,
    homebrew_creatures: payload.homebrew_creatures,
    homebrew_spells: payload.homebrew_spells,
    updated_at: nextStamp(expectedUpdatedAt),
  };

  const write = async (
    row: Record<string, unknown>,
  ): Promise<
    | { ok: true; result: SaveBlobResult }
    | { ok: false; error: { code?: string; message: string } }
  > => {
    if (expectedUpdatedAt == null) {
      const { data, error } = await withTimeout(
        client
          .from('user_blobs')
          .insert({ user_id: userId, ...row })
          .select('updated_at'),
        'cloud save',
      );
      if (error) {
        if (error.code === UNIQUE_VIOLATION) {
          return { ok: true, result: { kind: 'stale' } };
        }
        return { ok: false, error };
      }
      return { ok: true, result: savedFrom(data, row) };
    }
    const { data, error } = await withTimeout(
      client
        .from('user_blobs')
        .update(row)
        .eq('user_id', userId)
        .eq('updated_at', expectedUpdatedAt)
        .select('updated_at'),
      'cloud save',
    );
    if (error) return { ok: false, error };
    if (!Array.isArray(data) || data.length === 0) {
      return { ok: true, result: { kind: 'stale' } };
    }
    return { ok: true, result: savedFrom(data, row) };
  };

  if (portraitColumn !== 'absent') {
    const attempt = await write({ ...base, portraits: payload.portraits ?? [] });
    if (attempt.ok) {
      portraitColumn = 'present';
      return attempt.result;
    }
    if (!isMissingPortraitColumn(attempt.error)) {
      throw new Error(attempt.error.message);
    }
    noteMissingColumn();
  }

  const attempt = await write(base);
  if (!attempt.ok) throw new Error(attempt.error.message);
  return attempt.result;
}

function savedFrom(data: unknown, row: Record<string, unknown>): SaveBlobResult {
  const first = Array.isArray(data) ? (data[0] as { updated_at?: unknown }) : null;
  const stamp =
    typeof first?.updated_at === 'string'
      ? first.updated_at
      : (row.updated_at as string);
  return { kind: 'saved', updatedAt: stamp };
}

/** True when this project's table can carry portraits. Null before first sync. */
export function portraitSyncAvailable(): boolean | null {
  return portraitColumn === 'unknown' ? null : portraitColumn === 'present';
}
