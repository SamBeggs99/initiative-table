import { describe, expect, it } from 'vitest';
import {
  askingPrice,
  blankVendor,
  blankVendorItem,
  buyFromVendor,
  entriesForVendor,
  inStock,
  ledgerTotals,
  offerPrice,
  reverseStock,
  searchVendors,
  sellToVendor,
  stockValue,
  totalsByBuyer,
  totalsBySession,
  totalsByVendor,
} from './vendors';
import type { LedgerEntry, PartyMember, Vendor } from '../types';

function shop(patch: Partial<Vendor> = {}): Vendor {
  return {
    ...blankVendor('camp-1', 'Hammer & Tongs'),
    trade: 'Blacksmith',
    location: 'Greenest',
    ...patch,
  };
}

function stocked(): Vendor {
  return shop({
    stock: [
      { ...blankVendorItem('Longsword', 1500), id: 'i-sword', quantity: 2 },
      { ...blankVendorItem('Rope, 50 ft', 100), id: 'i-rope', quantity: null },
    ],
  });
}

const buyer = { id: 'pc-1', name: 'Kael' };

describe('pricing', () => {
  it('applies the shop markup at the till, leaving the shelf price alone', () => {
    const vendor = shop({ priceModifier: 1.2 });
    const item = { ...blankVendorItem('Shield', 1000) };
    expect(askingPrice(item, vendor)).toBe(1200);
    expect(item.priceCp).toBe(1000);
  });

  it('pays the buyback rate when the party sells', () => {
    expect(offerPrice(1500, shop())).toBe(750);
    expect(offerPrice(1500, shop({ buybackRate: 0.25 }))).toBe(375);
  });
});

describe('stock', () => {
  it('treats a null quantity as an unlimited supply', () => {
    expect(inStock({ ...blankVendorItem('Rope', 100), quantity: null })).toBe(true);
    expect(inStock({ ...blankVendorItem('Rope', 100), quantity: 0 })).toBe(false);
  });

  it('values only the lines it can count', () => {
    const value = stockValue(stocked());
    expect(value.valueCp).toBe(3000);
    expect(value.countedLines).toBe(1);
    expect(value.unlimitedLines).toBe(1);
  });

  it('searches names, trades and wares', () => {
    const vendors = [stocked(), shop({ name: 'Green Flask', trade: 'Apothecary' })];
    expect(searchVendors(vendors, 'apothecary').map((v) => v.name)).toEqual([
      'Green Flask',
    ]);
    expect(searchVendors(vendors, 'longsword').map((v) => v.name)).toEqual([
      'Hammer & Tongs',
    ]);
    expect(searchVendors(vendors, '')).toHaveLength(2);
  });
});

describe('buyFromVendor', () => {
  it('takes the goods off the shelf and writes what was charged', () => {
    const vendor = stocked();
    const result = buyFromVendor({
      vendor,
      itemId: 'i-sword',
      itemName: 'Longsword',
      unitCp: 1500,
      quantity: 2,
      buyer,
      sessionNumber: 4,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.vendor.stock.find((i) => i.id === 'i-sword')!.quantity).toBe(0);
    expect(result.entry.totalCp).toBe(3000);
    expect(result.entry.kind).toBe('buy');
    expect(result.entry.buyerId).toBe('pc-1');
    expect(result.entry.sessionNumber).toBe(4);
    // Pure — the shop handed in is untouched.
    expect(vendor.stock.find((i) => i.id === 'i-sword')!.quantity).toBe(2);
  });

  it('refuses to sell more than it has, and says how many are left', () => {
    const result = buyFromVendor({
      vendor: stocked(),
      itemId: 'i-sword',
      itemName: 'Longsword',
      unitCp: 1500,
      quantity: 3,
      buyer,
      sessionNumber: 1,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContain('Only 2');
  });

  it('never runs an unlimited line down', () => {
    const result = buyFromVendor({
      vendor: stocked(),
      itemId: 'i-rope',
      itemName: 'Rope, 50 ft',
      unitCp: 100,
      quantity: 9,
      buyer,
      sessionNumber: 1,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.vendor.stock.find((i) => i.id === 'i-rope')!.quantity).toBeNull();
    expect(result.entry.totalCp).toBe(900);
  });

  it('rejects a nonsense quantity', () => {
    const result = buyFromVendor({
      vendor: stocked(),
      itemId: 'i-sword',
      itemName: 'Longsword',
      unitCp: 1500,
      quantity: 0,
      buyer,
      sessionNumber: 1,
    });
    expect(result.ok).toBe(false);
  });
});

describe('sellToVendor', () => {
  it('pays the buyback rate and shelves the goods for buy-back', () => {
    const result = sellToVendor({
      vendor: stocked(),
      itemName: 'Ogre-hide cloak',
      listCp: 2000,
      quantity: 1,
      seller: buyer,
      sessionNumber: 2,
      restock: true,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.entry.kind).toBe('sell');
    expect(result.entry.totalCp).toBe(1000);
    const added = result.vendor.stock.find((i) => i.name === 'Ogre-hide cloak')!;
    expect(added.priceCp).toBe(2000);
    expect(added.quantity).toBe(1);
  });

  it('stacks onto a shelf line it already carries', () => {
    const result = sellToVendor({
      vendor: stocked(),
      itemName: 'longsword',
      listCp: 1500,
      quantity: 3,
      seller: buyer,
      sessionNumber: 2,
      restock: true,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.vendor.stock).toHaveLength(2);
    expect(result.vendor.stock.find((i) => i.id === 'i-sword')!.quantity).toBe(5);
  });

  it('leaves an unlimited line unlimited', () => {
    const result = sellToVendor({
      vendor: stocked(),
      itemName: 'Rope, 50 ft',
      listCp: 100,
      quantity: 4,
      seller: buyer,
      sessionNumber: 2,
      restock: true,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.vendor.stock.find((i) => i.id === 'i-rope')!.quantity).toBeNull();
  });

  it('can price goods without shelving them', () => {
    const result = sellToVendor({
      vendor: stocked(),
      itemName: 'Pile of gnoll teeth',
      listCp: 500,
      quantity: 1,
      seller: { name: 'The party' },
      sessionNumber: 2,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.vendor.stock).toHaveLength(2);
    expect(result.entry.itemId).toBeUndefined();
    expect(result.entry.buyerId).toBeUndefined();
  });

  it('honours an overridden payout', () => {
    const result = sellToVendor({
      vendor: stocked(),
      itemName: 'Signet ring',
      listCp: 2000,
      payoutCp: 2500,
      quantity: 1,
      seller: buyer,
      sessionNumber: 2,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.entry.totalCp).toBe(2500);
  });
});

describe('reverseStock', () => {
  it('puts a purchase back on the shelf', () => {
    const vendor = stocked();
    const bought = buyFromVendor({
      vendor,
      itemId: 'i-sword',
      itemName: 'Longsword',
      unitCp: 1500,
      quantity: 2,
      buyer,
      sessionNumber: 1,
    });
    if (!bought.ok) throw new Error('expected a sale');
    const back = reverseStock(bought.vendor, bought.entry);
    expect(back.stock.find((i) => i.id === 'i-sword')!.quantity).toBe(2);
  });

  it('takes a sale back off the shelf', () => {
    const sold = sellToVendor({
      vendor: stocked(),
      itemName: 'Longsword',
      listCp: 1500,
      quantity: 2,
      seller: buyer,
      sessionNumber: 1,
      restock: true,
    });
    if (!sold.ok) throw new Error('expected a sale');
    const back = reverseStock(sold.vendor, sold.entry);
    expect(back.stock.find((i) => i.id === 'i-sword')!.quantity).toBe(2);
  });

  it('reverses money only when the shelf line is gone', () => {
    const vendor = stocked();
    const entry: LedgerEntry = {
      id: 'l-1',
      at: 0,
      sessionNumber: 1,
      kind: 'buy',
      vendorId: vendor.id,
      vendorName: vendor.name,
      itemId: 'i-deleted',
      itemName: 'Ghost item',
      quantity: 1,
      totalCp: 100,
      buyerName: 'Kael',
      note: '',
    };
    expect(reverseStock(vendor, entry)).toEqual(vendor);
  });
});

describe('spend totals', () => {
  const entries: LedgerEntry[] = [
    {
      id: 'l-1',
      at: 10,
      sessionNumber: 3,
      kind: 'buy',
      vendorId: 'v-1',
      vendorName: 'Hammer & Tongs',
      itemName: 'Longsword',
      quantity: 1,
      totalCp: 1500,
      buyerId: 'pc-1',
      buyerName: 'Kael',
      note: '',
    },
    {
      id: 'l-2',
      at: 20,
      sessionNumber: 3,
      kind: 'sell',
      vendorId: 'v-1',
      vendorName: 'Hammer & Tongs',
      itemName: 'Rusted helm',
      quantity: 1,
      totalCp: 500,
      buyerId: 'pc-1',
      buyerName: 'Kael',
      note: '',
    },
    {
      id: 'l-3',
      at: 30,
      sessionNumber: 4,
      kind: 'buy',
      vendorId: 'v-2',
      vendorName: 'Green Flask',
      itemName: 'Potion of healing',
      quantity: 2,
      totalCp: 10000,
      buyerName: 'The party',
      note: '',
    },
  ];

  it('separates what went out from what came in', () => {
    const totals = ledgerTotals(entries);
    expect(totals.spentCp).toBe(11500);
    expect(totals.earnedCp).toBe(500);
    expect(totals.netCp).toBe(11000);
    expect(totals.purchases).toBe(2);
    expect(totals.sales).toBe(1);
  });

  it('groups by shop, biggest spender first', () => {
    const rows = totalsByVendor(entries);
    expect(rows.map((r) => r.label)).toEqual(['Green Flask', 'Hammer & Tongs']);
    expect(rows[0]!.totals.spentCp).toBe(10000);
  });

  it('lists every character, including the ones who spent nothing', () => {
    const party = [
      { id: 'pc-1', name: 'Kael' },
      { id: 'pc-2', name: 'Bree' },
    ] as PartyMember[];
    const rows = totalsByBuyer(entries, party);
    const bree = rows.find((r) => r.label === 'Bree')!;
    const kael = rows.find((r) => r.label === 'Kael')!;
    const party_ = rows.find((r) => r.key === '__party__')!;
    expect(bree.totals.spentCp).toBe(0);
    expect(kael.totals.spentCp).toBe(1500);
    expect(kael.totals.earnedCp).toBe(500);
    expect(party_.totals.spentCp).toBe(10000);
  });

  it('groups by session, newest first', () => {
    const rows = totalsBySession(entries);
    expect(rows.map((r) => r.label)).toEqual(['Session 4', 'Session 3']);
  });

  it('filters to one shop', () => {
    expect(entriesForVendor(entries, 'v-2')).toHaveLength(1);
  });
});
