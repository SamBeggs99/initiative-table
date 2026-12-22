import { useMemo, useState } from 'react';
import { Plus, Search, Store, X } from 'lucide-react';
import { lazyRetry } from '../lib/lazy-retry';
import { LazyOverlay } from './ui/LazyOverlay';
import { PromptDialog } from './ui/AskDialog';
import { selectActiveCampaign, useStore } from '../store';
import { getSystemAdapter } from '../systems';
import { formatCoins, modifierLabel } from '../lib/currency';
import {
  blankVendor,
  entriesForVendor,
  ledgerTotals,
  searchVendors,
  stockValue,
  totalsByBuyer,
  totalsBySession,
  totalsByVendor,
  type TotalsRow,
} from '../lib/vendors';

const ShopDialog = lazyRetry(() =>
  import('./vendors/ShopDialog').then((m) => ({ default: m.ShopDialog })),
);

type Breakdown = 'character' | 'shop' | 'session';

export function VendorPanel() {
  const campaign = useStore(selectActiveCampaign);
  const upsertVendor = useStore((s) => s.upsertVendor);

  const [query, setQuery] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [naming, setNaming] = useState(false);
  const [breakdown, setBreakdown] = useState<Breakdown>('character');

  const currency = getSystemAdapter(campaign?.system ?? 'dnd5e').currency;
  const ledger = useMemo(() => campaign?.ledger ?? [], [campaign?.ledger]);
  const totals = useMemo(() => ledgerTotals(ledger), [ledger]);

  const vendors = useMemo(
    () => (campaign ? searchVendors(campaign.vendors ?? [], query) : []),
    [campaign, query],
  );

  const rows: TotalsRow[] = useMemo(() => {
    if (!campaign) return [];
    if (breakdown === 'shop') return totalsByVendor(ledger);
    if (breakdown === 'session') return totalsBySession(ledger);
    return totalsByBuyer(ledger, campaign.party);
  }, [breakdown, campaign, ledger]);

  if (!campaign) return null;

  const thisSession = ledgerTotals(
    ledger.filter((e) => e.sessionNumber === (campaign.sessionNumber ?? 1)),
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2.5">
      <div className="flex flex-wrap gap-1">
        <button
          type="button"
          className="btn btn-sm btn-accent"
          onClick={() => setNaming(true)}
        >
          <Plus size={12} aria-hidden />
          New shop
        </button>
      </div>

      {(campaign.vendors ?? []).length > 0 && (
        <label className="relative block">
          <span className="sr-only">Search shops</span>
          <Search
            size={13}
            className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted"
            aria-hidden
          />
          <input
            className="field w-full pr-7 pl-8 text-xs"
            placeholder="Search shops, trades, wares…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button
              type="button"
              className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded p-0.5 text-muted hover:text-text"
              aria-label="Clear search"
              onClick={() => setQuery('')}
            >
              <X size={12} aria-hidden />
            </button>
          )}
        </label>
      )}

      <ul className="max-h-56 min-h-0 space-y-0.5 overflow-auto text-sm">
        {vendors.length === 0 ? (
          <li className="rounded border border-dashed border-border p-3 text-xs text-muted">
            {(campaign.vendors ?? []).length === 0
              ? 'No shops yet — add the smith, apothecary, or fence to track stock and party spend.'
              : 'No matches.'}
          </li>
        ) : (
          vendors.map((vendor) => {
            const spent = ledgerTotals(entriesForVendor(ledger, vendor.id));
            const shelf = stockValue(vendor);
            return (
              <li key={vendor.id}>
                <button
                  type="button"
                  className="w-full rounded-md border border-transparent px-2 py-1.5 text-left transition-colors hover:border-border hover:bg-panel-2"
                  onClick={() => setOpenId(vendor.id)}
                >
                  <div className="flex items-center gap-1.5">
                    <Store size={13} className="shrink-0 text-accent/80" aria-hidden />
                    <span className="truncate text-[13px] font-medium text-text">
                      {vendor.name || 'Unnamed shop'}
                    </span>
                    {vendor.priceModifier !== 1 && (
                      <span className="ml-auto shrink-0 font-mono-stats text-[10px] text-accent">
                        {modifierLabel(vendor.priceModifier)}
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 truncate text-[10px] text-muted">
                    {[vendor.trade, vendor.location].filter(Boolean).join(' · ') ||
                      'No trade set'}
                    {' · '}
                    {vendor.stock.length}{' '}
                    {vendor.stock.length === 1 ? 'item' : 'items'}
                    {shelf.countedLines > 0 &&
                      ` · ${formatCoins(shelf.valueCp, currency)}`}
                  </div>
                  {spent.spentCp + spent.earnedCp > 0 && (
                    <div className="mt-0.5 font-mono-stats text-[10px] tabular-nums text-muted">
                      {spent.spentCp > 0 && (
                        <span className="text-accent">
                          −{formatCoins(spent.spentCp, currency)}
                        </span>
                      )}
                      {spent.earnedCp > 0 && (
                        <span className="ml-1.5 text-heal">
                          +{formatCoins(spent.earnedCp, currency)}
                        </span>
                      )}
                    </div>
                  )}
                </button>
              </li>
            );
          })
        )}
      </ul>

      <section className="rounded border border-border bg-panel-2 p-2">
        <div className="mb-1 flex items-baseline justify-between gap-2">
          <h3 className="section-title">Party spend</h3>
          <span className="font-mono-stats text-[11px] tabular-nums text-muted">
            session {campaign.sessionNumber ?? 1}:{' '}
            {formatCoins(thisSession.spentCp, currency)}
          </span>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {(
            [
              ['Spent', totals.spentCp, 'text-accent'],
              ['Earned', totals.earnedCp, 'text-heal'],
              ['Net out', totals.netCp, 'text-text'],
            ] as const
          ).map(([label, cp, tone]) => (
            <div key={label}>
              <div className="text-[10px] text-muted">{label}</div>
              <div
                className={`font-mono-stats text-sm tabular-nums ${tone}`}
              >
                {formatCoins(cp, currency)}
              </div>
            </div>
          ))}
        </div>

        {ledger.length === 0 ? (
          <p className="mt-2 text-[11px] text-muted">
            Nothing bought or sold yet. Buying from a shop records it here and
            in the session log.
          </p>
        ) : (
          <>
            <div
              className="seg mt-2 grid-cols-3"
              role="tablist"
              aria-label="Spend breakdown"
            >
              {(
                [
                  ['character', 'By character'],
                  ['shop', 'By shop'],
                  ['session', 'By session'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={breakdown === id}
                  className="seg-item"
                  onClick={() => setBreakdown(id)}
                >
                  {label}
                </button>
              ))}
            </div>
            <ul className="mt-1 max-h-40 space-y-0.5 overflow-auto">
              {rows.map((row) => (
                <li
                  key={row.key}
                  className="flex items-baseline justify-between gap-2 px-1"
                >
                  <span className="min-w-0 flex-1 truncate text-xs text-text">
                    {row.label}
                  </span>
                  {row.totals.earnedCp > 0 && (
                    <span className="shrink-0 font-mono-stats text-[11px] tabular-nums text-heal">
                      +{formatCoins(row.totals.earnedCp, currency)}
                    </span>
                  )}
                  <span className="shrink-0 font-mono-stats text-xs tabular-nums text-accent">
                    {formatCoins(row.totals.spentCp, currency)}
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      {naming && (
        <PromptDialog
          title="New shop"
          label="What is it called?"
          placeholder="Hammer & Tongs"
          confirmLabel="Open shop"
          onCancel={() => setNaming(false)}
          onSubmit={(value) => {
            const vendor = blankVendor(campaign.id, value.trim() || 'New shop');
            upsertVendor(vendor);
            setNaming(false);
            setOpenId(vendor.id);
          }}
        />
      )}

      {openId && (
        <LazyOverlay>
          <ShopDialog vendorId={openId} onClose={() => setOpenId(null)} />
        </LazyOverlay>
      )}
    </div>
  );
}
