import { describe, expect, it } from 'vitest';
import { exportCampaignPayload, parseCampaignImport } from './campaign-io';
import { totalsByBuyer } from './vendors';
import type { Campaign, LedgerEntry, PartyMember } from '../types';

function campaign(patch: Partial<Campaign> = {}): Campaign {
  return {
    id: 'c1',
    name: 'Solamento',
    system: 'dnd5e',
    party: [],
    npcs: [],
    trackers: [],
    notes: '',
    lastOpened: 0,
    ...patch,
  };
}

function line(patch: Partial<LedgerEntry>): LedgerEntry {
  return {
    id: crypto.randomUUID(),
    at: 0,
    sessionNumber: 1,
    kind: 'buy',
    vendorId: 'v1',
    vendorName: 'Shop',
    itemName: 'Rope',
    quantity: 1,
    totalCp: 100,
    buyerName: 'The party',
    note: '',
    ...patch,
  };
}

describe('parseCampaignImport: malformed input', () => {
  it.each([
    ['party object', { campaign: { name: 'X', system: 'dnd5e', party: {} } }],
    [
      'relationships object',
      {
        campaign: {
          name: 'X',
          system: 'dnd5e',
          npcs: [{ id: 'n1', name: 'N', relationships: {} }],
        },
      },
    ],
    ['vendors object', { campaign: { name: 'X', system: 'dnd5e', vendors: {} } }],
    [
      'stock object',
      { campaign: { name: 'X', system: 'dnd5e', vendors: [{ id: 'v', stock: 5 }] } },
    ],
    ['ledger string', { campaign: { name: 'X', system: 'dnd5e', ledger: 'x' } }],
    ['trackers object', { campaign: { name: 'X', system: 'dnd5e', trackers: {} } }],
    [
      'combatants object',
      {
        campaign: { name: 'X', system: 'dnd5e' },
        combat: { combatants: {}, loot: {} },
      },
    ],
  ])('does not throw on %s', (_label, input) => {
    const result = parseCampaignImport(JSON.stringify(input));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(Array.isArray(result.payload.campaign.party)).toBe(true);
      expect(Array.isArray(result.payload.campaign.npcs)).toBe(true);
    }
  });

  it('returns an error rather than throwing on hostile values', () => {
    const result = parseCampaignImport(
      JSON.stringify({
        campaign: { name: 'X', system: 'dnd5e', party: [{ id: 'p' }] },
        combat: { combatants: [null, 3, { id: 'x' }] },
      }),
    );
    expect(result.ok).toBe(true);
  });

  it('rejects a campaign with no name or system', () => {
    expect(parseCampaignImport('{"campaign":{}}').ok).toBe(false);
    expect(
      parseCampaignImport('{"campaign":{"name":"X","system":"gurps"}}').ok,
    ).toBe(false);
    expect(parseCampaignImport('{"campaign":{"system":"pf2e"}}').ok).toBe(false);
    expect(
      parseCampaignImport('{"id":"c","name":"X","party":[],"system":"nope"}').ok,
    ).toBe(false);
  });

  it('defaults notes to an empty string', () => {
    const result = parseCampaignImport('{"campaign":{"name":"X","system":"pf2e"}}');
    expect(result.ok && result.payload.campaign.notes).toBe('');
  });
});

describe('ledger buyers across export/import', () => {
  it('keeps a deleted member\'s spend apart from the party purse', () => {
    const alive: PartyMember = { id: 'p-alive', name: 'Ana' } as PartyMember;
    const source = campaign({
      party: [alive],
      ledger: [
        line({ buyerId: 'p-gone', buyerName: 'Bram', totalCp: 500 }),
        line({ buyerId: undefined, buyerName: 'The party', totalCp: 70 }),
        line({ buyerId: 'p-alive', buyerName: 'Ana', totalCp: 30 }),
      ],
    });

    const before = totalsByBuyer(source.ledger!, source.party);
    const result = parseCampaignImport(
      JSON.stringify(exportCampaignPayload(source)),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const imported = result.payload.campaign;
    const after = totalsByBuyer(imported.ledger!, imported.party);

    const summary = (rows: typeof before) =>
      rows.map((r) => [r.label, r.totals.spentCp]).sort();
    expect(summary(after)).toEqual(summary(before));
    expect(summary(after)).toEqual(
      [
        ['Ana', 30],
        ['Bram', 500],
        ['The party', 70],
      ].sort(),
    );
    // The live member's link is still re-keyed onto the new sheet.
    const anaLine = imported.ledger!.find((e) => e.buyerName === 'Ana')!;
    expect(anaLine.buyerId).toBe(imported.party[0]!.id);
  });
});
