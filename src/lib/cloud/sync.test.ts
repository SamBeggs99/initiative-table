import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Campaign } from '../../types';

/*
 * The sync loop listens on `document` for the tab hiding. Tests run under the
 * `node` environment, so give it a document that accepts listeners and does
 * nothing — hoisted, because the store installs its own at import time.
 */
vi.hoisted(() => {
  if (!('document' in globalThis)) {
    Object.defineProperty(globalThis, 'document', {
      value: {
        visibilityState: 'visible',
        addEventListener: () => {},
        removeEventListener: () => {},
      },
      configurable: true,
      writable: true,
    });
  }
});

/**
 * An in-memory `user_blobs` table behind the slice of the Supabase query
 * builder the app uses. Every write is stamped by the "server" in Postgres's
 * own format (microseconds, `+00:00`), the way the trigger in
 * supabase/schema.sql does, so the tests prove the client stores and sends
 * back the server's string rather than its own clock.
 */
interface Row {
  user_id: string;
  store: { campaigns: Campaign[]; [k: string]: unknown };
  homebrew_creatures: unknown[];
  homebrew_spells: unknown[];
  portraits: unknown[];
  updated_at: string;
}

const db = vi.hoisted(() => ({
  row: null as unknown as Row | null,
  clock: 0,
  writes: 0,
}));

function serverStamp(): string {
  db.clock += 1;
  return `2026-12-22T10:00:00.${String(db.clock).padStart(6, '0')}+00:00`;
}

type Result = { data: unknown; error: { code?: string; message: string } | null };

class FakeQuery implements PromiseLike<Result> {
  private op: 'select' | 'insert' | 'update' = 'select';
  private payload: Record<string, unknown> = {};
  private filters: [string, unknown][] = [];
  private single = false;

  select(): this {
    return this;
  }
  insert(row: Record<string, unknown>): this {
    this.op = 'insert';
    this.payload = row;
    return this;
  }
  update(row: Record<string, unknown>): this {
    this.op = 'update';
    this.payload = row;
    return this;
  }
  eq(column: string, value: unknown): this {
    this.filters.push([column, value]);
    return this;
  }
  maybeSingle(): this {
    this.single = true;
    return this;
  }

  private run(): Result {
    const row = db.row;
    const matches = (r: Row) =>
      this.filters.every(([c, v]) => (r as unknown as Record<string, unknown>)[c] === v);
    if (this.op === 'select') {
      const hit = row && matches(row) ? structuredClone(row) : null;
      return { data: this.single ? hit : hit ? [hit] : [], error: null };
    }
    if (this.op === 'insert') {
      if (row) return { data: null, error: { code: '23505', message: 'duplicate key' } };
      db.writes += 1;
      db.row = { ...(structuredClone(this.payload) as unknown as Row), updated_at: serverStamp() };
      return { data: [{ updated_at: db.row.updated_at }], error: null };
    }
    if (!row || !matches(row)) return { data: [], error: null };
    db.writes += 1;
    db.row = {
      ...row,
      ...(structuredClone(this.payload) as unknown as Partial<Row>),
      updated_at: serverStamp(),
    };
    return { data: [{ updated_at: db.row.updated_at }], error: null };
  }

  then<A = Result, B = never>(
    onFulfilled?: ((value: Result) => A | PromiseLike<A>) | null,
    onRejected?: ((reason: unknown) => B | PromiseLike<B>) | null,
  ): PromiseLike<A | B> {
    return Promise.resolve()
      .then(() => this.run())
      .then(onFulfilled, onRejected);
  }
}

vi.mock('./client', () => ({
  getSupabase: () => ({
    from: () => new FakeQuery(),
    auth: {
      getSession: async () => ({ data: { session: { user: { id: 'u1' } } } }),
    },
  }),
}));

import { useStore } from '../../store';
import { nextStamp, saveUserBlob } from './blobs';
import { getCloudStatus } from './status';
import {
  cloudConflictPending,
  flushCloudNow,
  onCloudConflict,
  pushCloudNow,
  StaleCloudWriteError,
  startCloudSync,
  stopCloudSync,
  type CloudConflict,
} from './sync';

function campaign(id: string, name: string): Campaign {
  return {
    id,
    name,
    system: 'dnd5e',
    sessionNumber: 1,
    lastOpened: 0,
    party: [],
    npcs: [],
    trackers: [],
    sessionNotes: [],
  } as unknown as Campaign;
}

function cloudRow(campaigns: Campaign[]): Row {
  return {
    user_id: 'u1',
    store: {
      campaigns,
      activeCampaignId: campaigns[0]?.id ?? null,
      encounters: [],
      combatByCampaign: {},
      settings: useStore.getState().settings,
    },
    homebrew_creatures: [],
    homebrew_spells: [],
    portraits: [],
    updated_at: serverStamp(),
  };
}

/** This device and the cloud both hold `campaigns`, in step at the row's stamp. */
function inStep(campaigns: Campaign[]): void {
  db.row = cloudRow(campaigns);
  useStore.setState({
    campaigns,
    activeCampaignId: campaigns[0]?.id ?? null,
    encounters: [],
    combatByCampaign: {},
  });
  useStore.setState({
    cloudMeta: { dirtySince: null, lastSyncedAt: db.row.updated_at },
  });
}

/** Another device saves: the laptop that pushed while this tablet sat open. */
function otherDeviceSaves(campaigns: Campaign[]): void {
  db.row = { ...cloudRow(campaigns), updated_at: serverStamp() };
}

function renameFirstCampaign(name: string): void {
  const [first, ...rest] = useStore.getState().campaigns;
  useStore.setState({ campaigns: [{ ...first, name }, ...rest] });
}

const cloudNames = () => db.row?.store.campaigns.map((c) => c.name);

let conflicts: CloudConflict[] = [];
let unsubConflict: () => void = () => {};

beforeEach(() => {
  db.row = null;
  db.writes = 0;
  conflicts = [];
  unsubConflict = onCloudConflict((c) => conflicts.push(c));
});

afterEach(() => {
  unsubConflict();
  stopCloudSync();
});

describe('nextStamp', () => {
  it('is never at or before the baseline, even with a clock that runs behind', () => {
    const baseline = '2026-12-22T10:00:00.123456+00:00';
    const behind = Date.parse('2026-12-22T09:00:00Z');
    expect(Date.parse(nextStamp(baseline, behind))).toBeGreaterThan(Date.parse(baseline));
  });

  it('uses the clock when there is no baseline', () => {
    expect(nextStamp(null, 0)).toBe('1970-01-01T00:00:00.000Z');
  });
});

describe('saveUserBlob', () => {
  const payload = () => ({
    store: {
      campaigns: [campaign('c1', 'Mine')],
      activeCampaignId: 'c1',
      encounters: [],
      combatByCampaign: {},
      settings: useStore.getState().settings,
    },
    homebrew_creatures: [],
    homebrew_spells: [],
    portraits: [],
  });

  it('writes when the row is still at the baseline and returns the server stamp', async () => {
    db.row = cloudRow([campaign('c1', 'Old')]);
    const result = await saveUserBlob('u1', payload(), db.row.updated_at);
    expect(result).toEqual({ kind: 'saved', updatedAt: db.row?.updated_at });
    expect(cloudNames()).toEqual(['Mine']);
  });

  it('writes nothing when the row has moved past the baseline', async () => {
    db.row = cloudRow([campaign('c1', 'Old')]);
    const baseline = db.row.updated_at;
    otherDeviceSaves([campaign('c1', 'Newer'), campaign('c2', 'Laptop')]);
    const result = await saveUserBlob('u1', payload(), baseline);
    expect(result).toEqual({ kind: 'stale' });
    expect(cloudNames()).toEqual(['Newer', 'Laptop']);
  });

  it('inserts a first row, and refuses to replace one it never saw', async () => {
    expect((await saveUserBlob('u1', payload(), null))?.kind).toBe('saved');
    db.row = cloudRow([campaign('c9', 'Someone else first')]);
    expect(await saveUserBlob('u1', payload(), null)).toEqual({ kind: 'stale' });
    expect(cloudNames()).toEqual(['Someone else first']);
  });
});

describe('a push after another device saved', () => {
  async function tabletOpenWhileLaptopSaves(): Promise<CloudConflict> {
    inStep([campaign('c1', 'Solamento')]);
    expect((await startCloudSync()).kind).toBe('in-step');

    otherDeviceSaves([campaign('c1', 'Solamento'), campaign('c2', 'Laptop prep')]);
    renameFirstCampaign('Tablet edit');
    await pushCloudNow();

    expect(conflicts).toHaveLength(1);
    return conflicts[0];
  }

  it('lands when nothing else has written, and the server stamp becomes the baseline', async () => {
    inStep([campaign('c1', 'Solamento')]);
    await startCloudSync();

    renameFirstCampaign('First');
    await pushCloudNow();
    expect(cloudNames()).toEqual(['First']);
    expect(useStore.getState().cloudMeta.lastSyncedAt).toBe(db.row?.updated_at);

    // The stored stamp is the server's string, so the next conditional write
    // matches it exactly.
    renameFirstCampaign('Second');
    await pushCloudNow();
    expect(cloudNames()).toEqual(['Second']);
    expect(conflicts).toHaveLength(0);
  });

  it('does not overwrite the newer cloud copy and asks the DM instead', async () => {
    const conflict = await tabletOpenWhileLaptopSaves();

    expect(cloudNames()).toEqual(['Solamento', 'Laptop prep']);
    expect(conflict.remoteCampaignCount).toBe(2);
    expect(conflict.localCampaignCount).toBe(1);
    expect(cloudConflictPending()).toBe(true);
    expect(getCloudStatus().status).toBe('error');
    // The edit is still marked unsaved on this device.
    expect(useStore.getState().cloudMeta.dirtySince).not.toBeNull();
  });

  it('holds further pushes, and tells sign-out nothing landed', async () => {
    await tabletOpenWhileLaptopSaves();
    const writes = db.writes;

    renameFirstCampaign('Another tablet edit');
    await pushCloudNow();
    await expect(flushCloudNow({ awaitCompletion: true })).rejects.toBeInstanceOf(
      StaleCloudWriteError,
    );
    expect(db.writes).toBe(writes);
    expect(cloudNames()).toEqual(['Solamento', 'Laptop prep']);
  });

  it('rejects a sign-out push that is itself the stale one', async () => {
    inStep([campaign('c1', 'Solamento')]);
    await startCloudSync();
    otherDeviceSaves([campaign('c2', 'Laptop prep')]);
    renameFirstCampaign('Tablet edit');

    await expect(flushCloudNow({ awaitCompletion: true })).rejects.toBeInstanceOf(
      StaleCloudWriteError,
    );
    expect(cloudNames()).toEqual(['Laptop prep']);
    expect(conflicts).toHaveLength(1);
  });

  it('"Use the cloud copy" takes the newer row and resumes pushing', async () => {
    const conflict = await tabletOpenWhileLaptopSaves();
    await conflict.useRemote();

    expect(useStore.getState().campaigns.map((c) => c.name)).toEqual([
      'Solamento',
      'Laptop prep',
    ]);
    expect(cloudConflictPending()).toBe(false);
    expect(useStore.getState().cloudMeta).toEqual({
      dirtySince: null,
      lastSyncedAt: db.row?.updated_at,
    });

    renameFirstCampaign('After choosing');
    await pushCloudNow();
    expect(cloudNames()).toEqual(['After choosing', 'Laptop prep']);
  });

  it('"Keep this device" overwrites only the copy the DM was shown', async () => {
    const conflict = await tabletOpenWhileLaptopSaves();

    // The laptop saves yet again while the dialog is open.
    otherDeviceSaves([campaign('c3', 'Even newer')]);
    await expect(conflict.keepLocal()).rejects.toThrow(/changed again/);
    expect(cloudNames()).toEqual(['Even newer']);
    expect(cloudConflictPending()).toBe(true);

    // Choosing again, now informed, overwrites that newest copy.
    await conflict.keepLocal();
    expect(cloudNames()).toEqual(['Tablet edit']);
    expect(cloudConflictPending()).toBe(false);
    expect(useStore.getState().cloudMeta.lastSyncedAt).toBe(db.row?.updated_at);
  });

  it('saves over a cloud row that was emptied rather than asking', async () => {
    inStep([campaign('c1', 'Solamento')]);
    await startCloudSync();
    otherDeviceSaves([]);
    renameFirstCampaign('Tablet edit');

    await pushCloudNow();
    expect(conflicts).toHaveLength(0);
    expect(cloudNames()).toEqual(['Tablet edit']);
  });
});
