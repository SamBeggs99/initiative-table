import type { LedgerEntry, PartyMember, Vendor, VendorItem } from '../types';
import { scalePrice } from './currency';
import { newId } from './uuid';

/** Half the asking price is what a shop pays for second-hand adventuring gear. */
export const DEFAULT_BUYBACK_RATE = 0.5;

export function blankVendor(campaignId: string, name = ''): Vendor {
  return {
    id: newId(),
    campaignId,
    name,
    trade: '',
    location: '',
    priceModifier: 1,
    buybackRate: DEFAULT_BUYBACK_RATE,
    stock: [],
    notes: '',
    createdAt: Date.now(),
  };
}

export function blankVendorItem(name = '', priceCp = 0): VendorItem {
  return {
    id: newId(),
    name,
    priceCp,
    quantity: null,
    category: '',
    notes: '',
  };
}

export function searchVendors(vendors: Vendor[], query: string): Vendor[] {
  const q = query.trim().toLowerCase();
  const sorted = [...vendors].sort((a, b) => a.name.localeCompare(b.name));
  if (!q) return sorted;
  return sorted.filter((v) =>
    [v.name, v.trade, v.location, v.notes, ...v.stock.map((i) => i.name)]
      .join(' ')
      .toLowerCase()
      .includes(q),
  );
}

export function findVendor(
  vendors: Vendor[] | undefined,
  id: string,
): Vendor | undefined {
  return (vendors ?? []).find((v) => v.id === id);
}

/** What one of these costs at the till, after this shop's haggling. */
export function askingPrice(item: VendorItem, vendor: Vendor): number {
  return scalePrice(item.priceCp, vendor.priceModifier);
}

/** What this shop hands over for one of these. */
export function offerPrice(listCp: number, vendor: Vendor): number {
  return scalePrice(listCp, vendor.buybackRate);
}

/** A `null` quantity is an unlimited supply, so it is always in stock. */
export function inStock(item: VendorItem): boolean {
  return item.quantity === null || item.quantity > 0;
}

export function stockLabel(item: VendorItem): string {
  if (item.quantity === null) return 'unlimited';
  if (item.quantity <= 0) return 'out of stock';
  return `${item.quantity} left`;
}

/** Total shelf value at asking prices. Unlimited rows cannot be counted. */
export function stockValue(vendor: Vendor): {
  valueCp: number;
  countedLines: number;
  unlimitedLines: number;
} {
  let valueCp = 0;
  let countedLines = 0;
  let unlimitedLines = 0;
  for (const item of vendor.stock) {
    if (item.quantity === null) {
      unlimitedLines += 1;
      continue;
    }
    countedLines += 1;
    valueCp += askingPrice(item, vendor) * Math.max(0, item.quantity);
  }
  return { valueCp, countedLines, unlimitedLines };
}

export interface Trader {
  id?: string;
  name: string;
}

export type TradeResult =
  | { ok: true; vendor: Vendor; entry: LedgerEntry }
  | { ok: false; error: string };

export interface BuyRequest {
  vendor: Vendor;
  /** Shelf row being bought. Omit for an off-list sale the DM improvises. */
  itemId?: string;
  itemName: string;
  /** Price per unit actually charged, in copper. */
  unitCp: number;
  quantity: number;
  buyer: Trader;
  sessionNumber: number;
  note?: string;
}

/**
 * Sell a shelf row to the party: decrement the stock, and hand back the
 * ledger line that says what it cost. Pure — the caller stores both.
 */
export function buyFromVendor(req: BuyRequest): TradeResult {
  const quantity = Math.floor(req.quantity);
  if (!Number.isFinite(quantity) || quantity < 1) {
    return { ok: false, error: 'Buy at least one.' };
  }
  const name = req.itemName.trim();
  if (!name) return { ok: false, error: 'Give the item a name.' };

  let stock = req.vendor.stock;
  if (req.itemId) {
    const item = stock.find((i) => i.id === req.itemId);
    if (!item) return { ok: false, error: 'That is no longer on the shelf.' };
    if (item.quantity !== null) {
      if (item.quantity < quantity) {
        return {
          ok: false,
          error:
            item.quantity <= 0
              ? `${item.name} is out of stock.`
              : `Only ${item.quantity} ${item.name} left.`,
        };
      }
      stock = stock.map((i) =>
        i.id === item.id ? { ...i, quantity: (i.quantity ?? 0) - quantity } : i,
      );
    }
  }

  const unitCp = Math.max(0, Math.round(req.unitCp));
  return {
    ok: true,
    vendor: { ...req.vendor, stock },
    entry: {
      id: newId(),
      at: Date.now(),
      sessionNumber: req.sessionNumber,
      kind: 'buy',
      vendorId: req.vendor.id,
      vendorName: req.vendor.name,
      itemId: req.itemId,
      itemName: name,
      quantity,
      totalCp: unitCp * quantity,
      buyerId: req.buyer.id,
      buyerName: req.buyer.name,
      note: req.note?.trim() ?? '',
    },
  };
}

export interface SellRequest {
  vendor: Vendor;
  itemName: string;
  /** What it is worth on the shelf, before this shop's buyback cut. */
  listCp: number;
  /** Per-unit payout. Defaults to the shop's buyback rate on `listCp`. */
  payoutCp?: number;
  quantity: number;
  seller: Trader;
  sessionNumber: number;
  /**
   * Put it on the shelf, so the party can buy back the sword they regret.
   * Off by default for junk the DM is only pricing.
   */
  restock?: boolean;
  category?: string;
  note?: string;
}

/**
 * The party sells to the shop: pay them out, and (when restocking) add the
 * goods to the shelf at their list price so they can be bought back.
 */
export function sellToVendor(req: SellRequest): TradeResult {
  const quantity = Math.floor(req.quantity);
  if (!Number.isFinite(quantity) || quantity < 1) {
    return { ok: false, error: 'Sell at least one.' };
  }
  const name = req.itemName.trim();
  if (!name) return { ok: false, error: 'Give the item a name.' };

  const listCp = Math.max(0, Math.round(req.listCp));
  const unitCp =
    req.payoutCp === undefined
      ? offerPrice(listCp, req.vendor)
      : Math.max(0, Math.round(req.payoutCp));

  let stock = req.vendor.stock;
  let itemId: string | undefined;
  if (req.restock) {
    const existing = stock.find(
      (i) => i.name.trim().toLowerCase() === name.toLowerCase(),
    );
    if (existing) {
      itemId = existing.id;
      // An unlimited row stays unlimited — it already has as many as anyone
      // could want, and turning it into "3" would shrink the shelf.
      stock =
        existing.quantity === null
          ? stock
          : stock.map((i) =>
              i.id === existing.id
                ? { ...i, quantity: (i.quantity ?? 0) + quantity }
                : i,
            );
    } else {
      const added: VendorItem = {
        ...blankVendorItem(name, listCp),
        quantity,
        category: req.category?.trim() ?? '',
      };
      itemId = added.id;
      stock = [...stock, added];
    }
  }

  return {
    ok: true,
    vendor: { ...req.vendor, stock },
    entry: {
      id: newId(),
      at: Date.now(),
      sessionNumber: req.sessionNumber,
      kind: 'sell',
      vendorId: req.vendor.id,
      vendorName: req.vendor.name,
      itemId,
      itemName: name,
      quantity,
      totalCp: unitCp * quantity,
      buyerId: req.seller.id,
      buyerName: req.seller.name,
      note: req.note?.trim() ?? '',
    },
  };
}

/**
 * Put the shelf back the way it was before this line. A line whose shelf row
 * has since been deleted reverses the money only — there is nothing left to
 * restock, and conjuring the row back would re-stock goods the DM removed.
 */
export function reverseStock(vendor: Vendor, entry: LedgerEntry): Vendor {
  if (!entry.itemId) return vendor;
  const item = vendor.stock.find((i) => i.id === entry.itemId);
  if (!item || item.quantity === null) return vendor;
  const delta = entry.kind === 'buy' ? entry.quantity : -entry.quantity;
  return {
    ...vendor,
    stock: vendor.stock.map((i) =>
      i.id === item.id
        ? { ...i, quantity: Math.max(0, (i.quantity ?? 0) + delta) }
        : i,
    ),
  };
}

export interface LedgerTotals {
  spentCp: number;
  earnedCp: number;
  /** Spent minus earned — what the party is down on the whole. */
  netCp: number;
  purchases: number;
  sales: number;
}

export const EMPTY_TOTALS: LedgerTotals = {
  spentCp: 0,
  earnedCp: 0,
  netCp: 0,
  purchases: 0,
  sales: 0,
};

export function ledgerTotals(entries: LedgerEntry[]): LedgerTotals {
  let spentCp = 0;
  let earnedCp = 0;
  let purchases = 0;
  let sales = 0;
  for (const e of entries) {
    if (e.kind === 'sell') {
      earnedCp += e.totalCp;
      sales += 1;
    } else {
      spentCp += e.totalCp;
      purchases += 1;
    }
  }
  return { spentCp, earnedCp, netCp: spentCp - earnedCp, purchases, sales };
}

/** Newest first — the ledger is read from the top. */
export function recentFirst(entries: LedgerEntry[]): LedgerEntry[] {
  return [...entries].sort((a, b) => b.at - a.at);
}

export function entriesForVendor(
  entries: LedgerEntry[],
  vendorId: string,
): LedgerEntry[] {
  return entries.filter((e) => e.vendorId === vendorId);
}

export interface TotalsRow {
  key: string;
  label: string;
  totals: LedgerTotals;
}

/** Spend per shop, biggest first. A deleted shop keeps its snapshot name. */
export function totalsByVendor(entries: LedgerEntry[]): TotalsRow[] {
  const groups = new Map<string, LedgerEntry[]>();
  for (const e of entries) {
    const list = groups.get(e.vendorId);
    if (list) list.push(e);
    else groups.set(e.vendorId, [e]);
  }
  return [...groups.entries()]
    .map(([key, list]) => ({
      key,
      label: list[list.length - 1]!.vendorName || 'Unnamed shop',
      totals: ledgerTotals(list),
    }))
    .sort((a, b) => b.totals.spentCp - a.totals.spentCp);
}

/**
 * Spend per character. Every current party member appears, so "who has not
 * spent a copper" reads as easily as who has; lines paid out of the party
 * purse group under one unattributed row.
 */
export function totalsByBuyer(
  entries: LedgerEntry[],
  party: PartyMember[],
): TotalsRow[] {
  const rows = new Map<string, TotalsRow>();
  for (const member of party) {
    rows.set(member.id, {
      key: member.id,
      label: member.name,
      totals: { ...EMPTY_TOTALS },
    });
  }
  for (const e of entries) {
    const key = e.buyerId ?? '__party__';
    const row: TotalsRow = rows.get(key) ?? {
      key,
      label: e.buyerName || 'The party',
      totals: { ...EMPTY_TOTALS },
    };
    const t = row.totals;
    if (e.kind === 'sell') {
      t.earnedCp += e.totalCp;
      t.sales += 1;
    } else {
      t.spentCp += e.totalCp;
      t.purchases += 1;
    }
    t.netCp = t.spentCp - t.earnedCp;
    rows.set(key, row);
  }
  return [...rows.values()].sort((a, b) => b.totals.spentCp - a.totals.spentCp);
}

/** Spend per session, most recent session first. */
export function totalsBySession(entries: LedgerEntry[]): TotalsRow[] {
  const groups = new Map<number, LedgerEntry[]>();
  for (const e of entries) {
    const list = groups.get(e.sessionNumber);
    if (list) list.push(e);
    else groups.set(e.sessionNumber, [e]);
  }
  return [...groups.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([session, list]) => ({
      key: String(session),
      label: `Session ${session}`,
      totals: ledgerTotals(list),
    }));
}

/** One line for the session log. */
export function formatTradeLog(entry: LedgerEntry, priceText: string): string {
  const who = entry.buyerName || 'The party';
  const what =
    entry.quantity > 1 ? `${entry.quantity}× ${entry.itemName}` : entry.itemName;
  return entry.kind === 'buy'
    ? `${who} bought ${what} from ${entry.vendorName} for ${priceText}`
    : `${who} sold ${what} to ${entry.vendorName} for ${priceText}`;
}
