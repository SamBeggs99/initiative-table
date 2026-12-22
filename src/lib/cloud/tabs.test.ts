import { beforeEach, describe, expect, it } from 'vitest';
import { adoptOtherTabSave, flushPersist, useStore } from '../../store';
import type { Campaign } from '../../types';

const KEY = 'initiative-table';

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

/** What another tab would have written: the current save with other campaigns. */
function otherTabWrites(campaigns: Campaign[], lastSyncedAt: string): string {
  const saved = JSON.parse(localStorage.getItem(KEY) ?? '{"state":{}}');
  saved.state.campaigns = campaigns;
  saved.state.cloudMeta = { dirtySince: null, lastSyncedAt };
  const value = JSON.stringify(saved);
  localStorage.setItem(KEY, value);
  return value;
}

const names = () => useStore.getState().campaigns.map((c) => c.name);

beforeEach(() => {
  useStore.setState({ campaigns: [campaign('c1', 'This tab')] });
  useStore.setState({ cloudMeta: { dirtySince: null, lastSyncedAt: 'A' } });
  flushPersist();
});

describe('a save written by another tab', () => {
  it('is adopted, with that tab’s sync bookkeeping and no dirty stamp of its own', () => {
    const value = otherTabWrites([campaign('c1', 'Other tab'), campaign('c2', 'New')], 'B');
    adoptOtherTabSave({ key: KEY, newValue: value });

    expect(names()).toEqual(['Other tab', 'New']);
    expect(useStore.getState().cloudMeta).toEqual({ dirtySince: null, lastSyncedAt: 'B' });
  });

  it('loses to an edit this tab has not written yet, which is written instead', () => {
    useStore.setState({ campaigns: [campaign('c1', 'Typed just now')] });
    const value = otherTabWrites([campaign('c1', 'Other tab')], 'B');
    adoptOtherTabSave({ key: KEY, newValue: value });

    expect(names()).toEqual(['Typed just now']);
    const onDisk = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    expect(onDisk.state.campaigns.map((c: Campaign) => c.name)).toEqual(['Typed just now']);
  });

  it('ignores other keys and removals', () => {
    adoptOtherTabSave({ key: 'something-else', newValue: '{}' });
    adoptOtherTabSave({ key: KEY, newValue: null });
    expect(names()).toEqual(['This tab']);
  });
});
