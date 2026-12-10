import { beforeEach, describe, expect, it } from 'vitest';
import { bestiaryDb } from './bestiary/db';
import { useStore } from '../store';
import { migrateInlinePortraits } from './portrait-migrate';
import type { Campaign } from '../types';

function campaignWith(patch: Partial<Campaign>): Campaign {
  return {
    id: 'c1',
    name: 'Solamento',
    system: 'dnd5e',
    lastOpened: 0,
    party: [],
    npcs: [],
    trackers: [],
    notes: '',
    ...patch,
  } as Campaign;
}

beforeEach(async () => {
  await bestiaryDb.portraits.clear();
  await bestiaryDb.creatures.clear();
  useStore.setState({ campaigns: [], combatByCampaign: {} });
});

describe('migrateInlinePortraits', () => {
  it('moves a decodable inline portrait into the store', async () => {
    useStore.setState({
      campaigns: [
        campaignWith({
          party: [
            { id: 'p1', portraitDataUrl: `data:image/jpeg;base64,${btoa('abc')}` },
          ] as Campaign['party'],
        }),
      ],
    });
    await migrateInlinePortraits();
    const member = useStore.getState().campaigns[0]!.party[0]!;
    expect(member.portraitDataUrl).toBeUndefined();
    expect(member.portraitId).toBeTruthy();
    expect(await bestiaryDb.portraits.count()).toBe(1);
  });

  it('keeps an inline portrait it cannot decode', async () => {
    const broken = 'data:image/jpeg;base64,not!valid!base64';
    const notBase64 = 'data:image/svg+xml,<svg/>';
    useStore.setState({
      campaigns: [
        campaignWith({
          party: [{ id: 'p1', portraitDataUrl: broken }] as Campaign['party'],
          npcs: [{ id: 'n1', portraitDataUrl: notBase64 }] as Campaign['npcs'],
        }),
      ],
    });
    await bestiaryDb.creatures.put({
      id: 'h1',
      origin: 'homebrew',
      system: 'dnd5e',
      slug: 'h1',
      name: 'Mine',
      portraitDataUrl: broken,
    } as never);

    expect(await migrateInlinePortraits()).toBe(0);
    const c = useStore.getState().campaigns[0]!;
    expect(c.party[0]!.portraitDataUrl).toBe(broken);
    expect(c.npcs[0]!.portraitDataUrl).toBe(notBase64);
    expect((await bestiaryDb.creatures.get('h1'))!.portraitDataUrl).toBe(broken);
  });
});
