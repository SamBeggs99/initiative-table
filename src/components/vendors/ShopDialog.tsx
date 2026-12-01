import { useMemo, useState } from 'react';
import { Modal } from '../ui/Modal';
import { NumberField, NullableNumberField } from '../ui/NumberField';
import { ConfirmDialog } from '../ui/AskDialog';
import { selectActiveCampaign, useStore } from '../../store';
import { getSystemAdapter } from '../../systems';
import {
  formatCoins,
  modifierLabel,
  parseCoins,
  type CurrencyModel,
} from '../../lib/currency';
import {
  askingPrice,
  blankVendorItem,
  entriesForVendor,
  inStock,
  ledgerTotals,
  offerPrice,
  recentFirst,
  stockLabel,
  stockValue,
} from '../../lib/vendors';
import type { LedgerEntry, Vendor, VendorItem } from '../../types';

type Tab = 'shelf' | 'ledger' | 'shop';

const BOX = 'mt-0.5 rounded border border-border bg-panel-2 px-2 py-1 text-text';
const FIELD = `${BOX} w-full`;
/** Width is left to the caller: some of these sit inline in a shelf row. */
const NUM = `${BOX} font-mono-stats tabular-nums`;

/**
 * A price as a DM types it. The box stays text so `2 gp 5 sp` is as typeable
 * as `15gp`; what it parsed to is shown underneath, because a price that
 * silently read as something else is how a party gets overcharged.
 */
function CoinInput({
  text,
  onText,
  currency,
  label,
  placeholder = 'e.g. 15 gp',
  autoFocus,
}: {
  text: string;
  onText: (next: string) => void;
  currency: CurrencyModel;
  label: string;
  placeholder?: string;
  autoFocus?: boolean;
}) {
  const parsed = parseCoins(text, currency);
  const invalid = text.trim().length > 0 && parsed === null;
  return (
    <label className="block">
      <span className="text-xs text-muted">{label}</span>
      <input
        className={`${FIELD} ${invalid ? 'border-damage' : ''}`}
        value={text}
        placeholder={placeholder}
        autoFocus={autoFocus}
        onChange={(e) => onText(e.target.value)}
      />
      <span
        className={`mt-0.5 block text-[10px] ${
          invalid ? 'text-damage' : 'text-muted'
        }`}
      >
        {invalid
          ? 'Not a price — try “15 gp” or “2 gp 5 sp”.'
          : parsed === null
            ? ' '
            : formatCoins(parsed, currency)}
      </span>
    </label>
  );
}

function MoneyRow({
  label,
  cp,
  currency,
  tone,
}: {
  label: string;
  cp: number;
  currency: CurrencyModel;
  tone?: 'spend' | 'earn';
}) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <span className="text-xs text-muted">{label}</span>
      <span
        className={`font-mono-stats tabular-nums text-sm ${
          tone === 'earn'
            ? 'text-heal'
            : tone === 'spend'
              ? 'text-accent'
              : 'text-text'
        }`}
      >
        {formatCoins(cp, currency)}
      </span>
    </div>
  );
}

export function ShopDialog({
  vendorId,
  onClose,
}: {
  vendorId: string;
  onClose: () => void;
}) {
  const campaign = useStore(selectActiveCampaign);
  const vendor = useStore(
    (s) =>
      s.campaigns
        .find((c) => c.id === s.activeCampaignId)
        ?.vendors?.find((v) => v.id === vendorId) ?? null,
  );
  const upsertVendor = useStore((s) => s.upsertVendor);
  const deleteVendor = useStore((s) => s.deleteVendor);
  const buy = useStore((s) => s.buyFromVendor);
  const sell = useStore((s) => s.sellToVendor);
  const undoLedgerEntry = useStore((s) => s.undoLedgerEntry);

  const [tab, setTab] = useState<Tab>('shelf');
  const [buyerId, setBuyerId] = useState('');
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  const [itemDraft, setItemDraft] = useState<VendorItem | null>(null);
  const [itemPriceText, setItemPriceText] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [sellOpen, setSellOpen] = useState(false);
  const [sellName, setSellName] = useState('');
  const [sellWorth, setSellWorth] = useState('');
  const [sellQty, setSellQty] = useState(1);
  const [sellRestock, setSellRestock] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [confirmClose, setConfirmClose] = useState(false);

  const currency = getSystemAdapter(campaign?.system ?? 'dnd5e').currency;
  const ledger = useMemo(
    () =>
      vendor ? recentFirst(entriesForVendor(campaign?.ledger ?? [], vendor.id)) : [],
    [campaign?.ledger, vendor],
  );
  const totals = useMemo(() => ledgerTotals(ledger), [ledger]);

  const groups = useMemo(() => {
    if (!vendor) return [] as { label: string; items: VendorItem[] }[];
    const map = new Map<string, VendorItem[]>();
    for (const item of vendor.stock) {
      const key = item.category.trim() || '';
      const list = map.get(key);
      if (list) list.push(item);
      else map.set(key, [item]);
    }
    return [...map.entries()]
      .sort((a, b) => {
        if (!a[0]) return 1;
        if (!b[0]) return -1;
        return a[0].localeCompare(b[0]);
      })
      .map(([label, items]) => ({
        label: label || 'Everything else',
        items: [...items].sort((x, y) => x.name.localeCompare(y.name)),
      }));
  }, [vendor]);

  if (!campaign || !vendor) return null;

  const buyer =
    buyerId && campaign.party.find((p) => p.id === buyerId)
      ? {
          id: buyerId,
          name: campaign.party.find((p) => p.id === buyerId)!.name,
        }
      : { id: undefined, name: 'The party' };

  const patchVendor = (patch: Partial<Vendor>) =>
    upsertVendor({ ...vendor, ...patch });

  const patchStock = (id: string, patch: Partial<VendorItem>) =>
    patchVendor({
      stock: vendor.stock.map((i) => (i.id === id ? { ...i, ...patch } : i)),
    });

  const qtyFor = (item: VendorItem) => quantities[item.id] ?? 1;

  const doBuy = (item: VendorItem) => {
    setError(null);
    const result = buy({
      vendorId: vendor.id,
      itemId: item.id,
      itemName: item.name,
      unitCp: askingPrice(item, vendor),
      quantity: qtyFor(item),
      buyer,
    });
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setQuantities((q) => ({ ...q, [item.id]: 1 }));
  };

  const sellWorthCp = parseCoins(sellWorth, currency);
  const sellPayoutCp =
    sellWorthCp === null ? null : offerPrice(sellWorthCp, vendor) * sellQty;

  const doSell = () => {
    setError(null);
    if (sellWorthCp === null) {
      setError('Give the goods a worth, e.g. “15 gp”.');
      return;
    }
    const result = sell({
      vendorId: vendor.id,
      itemName: sellName,
      listCp: sellWorthCp,
      quantity: sellQty,
      seller: buyer,
      restock: sellRestock,
    });
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setSellName('');
    setSellWorth('');
    setSellQty(1);
    setSellOpen(false);
  };

  const shelf = stockValue(vendor);
  const haggled = vendor.priceModifier !== 1;

  return (
    <>
      <Modal
        title={vendor.name || 'Unnamed shop'}
        size="lg"
        onClose={onClose}
        footer={
          <>
            <span className="mr-auto text-[11px] text-muted">
              Spent here{' '}
              <span className="font-mono-stats tabular-nums text-accent">
                {formatCoins(totals.spentCp, currency)}
              </span>
              {totals.earnedCp > 0 && (
                <>
                  {' · earned '}
                  <span className="font-mono-stats tabular-nums text-heal">
                    {formatCoins(totals.earnedCp, currency)}
                  </span>
                </>
              )}
            </span>
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Done
            </button>
          </>
        }
      >
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <span className="badge-soft text-[10px]">
            {[vendor.trade, vendor.location].filter(Boolean).join(' · ') ||
              'No trade set'}
          </span>
          {haggled && (
            <span className="chip text-[10px]">
              Prices {modifierLabel(vendor.priceModifier)}
            </span>
          )}
          <span className="chip text-[10px]">
            Buys at {Math.round(vendor.buybackRate * 100)}%
          </span>
        </div>

        <div className="seg mb-3 grid-cols-3" role="tablist" aria-label="Shop">
          {(
            [
              ['shelf', `Shelf ${vendor.stock.length || ''}`.trim()],
              ['ledger', `Ledger ${ledger.length || ''}`.trim()],
              ['shop', 'Shop'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              className="seg-item"
              onClick={() => setTab(id)}
            >
              {label}
            </button>
          ))}
        </div>

        {error && (
          <p className="mb-2 rounded border border-damage/40 bg-panel-2 px-2 py-1 text-xs text-damage">
            {error}
          </p>
        )}

        {tab === 'shelf' && (
          <div className="space-y-3">
            <label className="flex items-center gap-2 text-xs text-muted">
              Paying:
              <select
                className="rounded border border-border bg-panel-2 px-2 py-1 text-sm text-text"
                value={buyerId}
                onChange={(e) => setBuyerId(e.target.value)}
              >
                <option value="">The party</option>
                {campaign.party.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>

            {vendor.stock.length === 0 ? (
              <p className="rounded border border-dashed border-border px-2 py-3 text-center text-xs text-muted">
                Nothing on the shelf yet. Add their wares below.
              </p>
            ) : (
              <div className="space-y-3">
                {groups.map((group) => (
                  <div key={group.label}>
                    <div className="section-title mb-1">{group.label}</div>
                    <ul className="space-y-0.5">
                      {group.items.map((item) => {
                        const unit = askingPrice(item, vendor);
                        const available = inStock(item);
                        const qty = qtyFor(item);
                        return (
                          <li
                            key={item.id}
                            className="rounded border border-border bg-panel px-2 py-1.5"
                          >
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                              <div className="min-w-0 flex-1">
                                <div className="flex items-baseline gap-2">
                                  <span className="truncate text-sm font-medium text-text">
                                    {item.name}
                                  </span>
                                  <span
                                    className={`shrink-0 whitespace-nowrap text-[10px] ${
                                      available ? 'text-muted' : 'text-damage'
                                    }`}
                                  >
                                    {stockLabel(item)}
                                  </span>
                                </div>
                                <div className="font-mono-stats text-[11px] tabular-nums text-muted">
                                  {formatCoins(unit, currency)} each
                                  {haggled && (
                                    <span className="ml-1 opacity-70">
                                      (list {formatCoins(item.priceCp, currency)})
                                    </span>
                                  )}
                                  {item.notes.trim() && (
                                    <span className="ml-1 opacity-70">
                                      · {item.notes.trim()}
                                    </span>
                                  )}
                                </div>
                              </div>
                              <NumberField
                                className={`${NUM} w-14 shrink-0`}
                                aria-label={`Quantity of ${item.name}`}
                                value={qty}
                                min={1}
                                max={item.quantity ?? 999}
                                onChange={(n) =>
                                  setQuantities((q) => ({ ...q, [item.id]: n }))
                                }
                              />
                              <button
                                type="button"
                                className="btn btn-accent btn-sm shrink-0"
                                disabled={!available}
                                title={
                                  available
                                    ? `Buy for ${formatCoins(unit * qty, currency)}`
                                    : 'Out of stock'
                                }
                                onClick={() => doBuy(item)}
                              >
                                Buy {formatCoins(unit * qty, currency)}
                              </button>
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm shrink-0"
                                title="Edit this line"
                                onClick={() => {
                                  const open = editingId === item.id;
                                  setEditingId(open ? null : item.id);
                                  setItemDraft(open ? null : { ...item });
                                  setItemPriceText(
                                    open
                                      ? ''
                                      : formatCoins(item.priceCp, currency),
                                  );
                                }}
                              >
                                Edit
                              </button>
                            </div>

                            {editingId === item.id && itemDraft && (
                              <div className="mt-2 grid grid-cols-2 gap-2 rounded border border-border bg-panel-2 p-2">
                                <label className="block">
                                  <span className="text-xs text-muted">Name</span>
                                  <input
                                    className={FIELD}
                                    value={itemDraft.name}
                                    onChange={(e) =>
                                      setItemDraft({
                                        ...itemDraft,
                                        name: e.target.value,
                                      })
                                    }
                                  />
                                </label>
                                <CoinInput
                                  label="List price"
                                  currency={currency}
                                  text={itemPriceText}
                                  onText={setItemPriceText}
                                />
                                <label className="block">
                                  <span className="text-xs text-muted">
                                    In stock (blank = unlimited)
                                  </span>
                                  <NullableNumberField
                                    className={`${NUM} w-full`}
                                    value={itemDraft.quantity}
                                    min={0}
                                    onChange={(n) =>
                                      setItemDraft({ ...itemDraft, quantity: n })
                                    }
                                  />
                                </label>
                                <label className="block">
                                  <span className="text-xs text-muted">
                                    Category
                                  </span>
                                  <input
                                    className={FIELD}
                                    value={itemDraft.category}
                                    onChange={(e) =>
                                      setItemDraft({
                                        ...itemDraft,
                                        category: e.target.value,
                                      })
                                    }
                                  />
                                </label>
                                <label className="col-span-2 block">
                                  <span className="text-xs text-muted">Note</span>
                                  <input
                                    className={FIELD}
                                    value={itemDraft.notes}
                                    onChange={(e) =>
                                      setItemDraft({
                                        ...itemDraft,
                                        notes: e.target.value,
                                      })
                                    }
                                  />
                                </label>
                                <div className="col-span-2 flex justify-end gap-2">
                                  <button
                                    type="button"
                                    className="btn btn-danger btn-sm mr-auto"
                                    onClick={() => {
                                      patchVendor({
                                        stock: vendor.stock.filter(
                                          (i) => i.id !== item.id,
                                        ),
                                      });
                                      setEditingId(null);
                                      setItemDraft(null);
                                    }}
                                  >
                                    Remove from shelf
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-ghost btn-sm"
                                    onClick={() => {
                                      setEditingId(null);
                                      setItemDraft(null);
                                    }}
                                  >
                                    Cancel
                                  </button>
                                  <button
                                    type="button"
                                    className="btn btn-primary btn-sm"
                                    onClick={() => {
                                      const price = parseCoins(
                                        itemPriceText,
                                        currency,
                                      );
                                      patchStock(item.id, {
                                        name:
                                          itemDraft.name.trim() || item.name,
                                        priceCp:
                                          price === null
                                            ? item.priceCp
                                            : Math.max(0, price),
                                        quantity: itemDraft.quantity,
                                        category: itemDraft.category,
                                        notes: itemDraft.notes,
                                      });
                                      setEditingId(null);
                                      setItemDraft(null);
                                    }}
                                  >
                                    Save
                                  </button>
                                </div>
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setAddOpen((v) => !v)}
              >
                {addOpen ? 'Cancel' : 'Add wares'}
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setSellOpen((v) => !v)}
              >
                {sellOpen ? 'Cancel' : 'Party sells'}
              </button>
              <span className="ml-auto font-mono-stats text-[11px] tabular-nums text-muted">
                Shelf worth {formatCoins(shelf.valueCp, currency)}
                {shelf.unlimitedLines > 0 &&
                  ` + ${shelf.unlimitedLines} unlimited`}
              </span>
            </div>

            {addOpen && (
              <AddWaresForm
                currency={currency}
                onAdd={(item) => {
                  patchVendor({ stock: [...vendor.stock, item] });
                }}
                onDone={() => setAddOpen(false)}
              />
            )}

            {sellOpen && (
              <div className="grid grid-cols-2 gap-2 rounded border border-border bg-panel-2 p-2">
                <label className="col-span-2 block">
                  <span className="text-xs text-muted">What they are selling</span>
                  <input
                    className={FIELD}
                    value={sellName}
                    autoFocus
                    placeholder="Ogre-hide cloak"
                    onChange={(e) => setSellName(e.target.value)}
                  />
                </label>
                <CoinInput
                  label="Worth (list price)"
                  currency={currency}
                  text={sellWorth}
                  onText={setSellWorth}
                />
                <label className="block">
                  <span className="text-xs text-muted">How many</span>
                  <NumberField
                    className={`${NUM} w-full`}
                    value={sellQty}
                    min={1}
                    onChange={setSellQty}
                  />
                </label>
                <label className="col-span-2 flex items-center gap-1.5 text-xs text-muted">
                  <input
                    type="checkbox"
                    checked={sellRestock}
                    onChange={(e) => setSellRestock(e.target.checked)}
                  />
                  Put it on the shelf, so they can buy it back
                </label>
                <div className="col-span-2 flex items-center justify-end gap-2">
                  <span className="mr-auto font-mono-stats text-[11px] tabular-nums text-muted">
                    {sellPayoutCp === null
                      ? `Pays ${Math.round(vendor.buybackRate * 100)}% of list`
                      : `Pays out ${formatCoins(sellPayoutCp, currency)}`}
                  </span>
                  <button
                    type="button"
                    className="btn btn-heal btn-sm"
                    onClick={doSell}
                  >
                    Sell to shop
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {tab === 'ledger' && (
          <div className="space-y-2">
            <div className="grid grid-cols-3 gap-2 rounded border border-border bg-panel-2 p-2">
              <MoneyRow
                label="Spent"
                cp={totals.spentCp}
                currency={currency}
                tone="spend"
              />
              <MoneyRow
                label="Earned"
                cp={totals.earnedCp}
                currency={currency}
                tone="earn"
              />
              <MoneyRow label="Net out" cp={totals.netCp} currency={currency} />
            </div>
            {ledger.length === 0 ? (
              <p className="rounded border border-dashed border-border px-2 py-3 text-center text-xs text-muted">
                No trade with this shop yet.
              </p>
            ) : (
              <ul className="max-h-72 space-y-0.5 overflow-auto">
                {ledger.map((entry) => (
                  <LedgerRow
                    key={entry.id}
                    entry={entry}
                    currency={currency}
                    onUndo={() => undoLedgerEntry(entry.id)}
                  />
                ))}
              </ul>
            )}
          </div>
        )}

        {tab === 'shop' && (
          <div className="grid grid-cols-2 gap-2">
            <label className="col-span-2 block">
              <span className="text-xs text-muted">Name</span>
              <input
                className={FIELD}
                value={vendor.name}
                onChange={(e) => patchVendor({ name: e.target.value })}
              />
            </label>
            <label className="block">
              <span className="text-xs text-muted">Trade</span>
              <input
                className={FIELD}
                value={vendor.trade}
                placeholder="Blacksmith"
                onChange={(e) => patchVendor({ trade: e.target.value })}
              />
            </label>
            <label className="block">
              <span className="text-xs text-muted">Location</span>
              <input
                className={FIELD}
                value={vendor.location}
                placeholder="Greenest, market row"
                onChange={(e) => patchVendor({ location: e.target.value })}
              />
            </label>
            <label className="col-span-2 block">
              <span className="text-xs text-muted">Shopkeeper</span>
              <select
                className={FIELD}
                value={vendor.npcId ?? ''}
                onChange={(e) =>
                  patchVendor({ npcId: e.target.value || undefined })
                }
              >
                <option value="">Nobody on the roster</option>
                {campaign.npcs.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-xs text-muted">
                Markup % ({modifierLabel(vendor.priceModifier)})
              </span>
              <NumberField
                className={`${NUM} w-full`}
                value={Math.round((vendor.priceModifier - 1) * 100)}
                min={-100}
                max={1000}
                onChange={(n) => patchVendor({ priceModifier: 1 + n / 100 })}
              />
            </label>
            <label className="block">
              <span className="text-xs text-muted">Pays % of list</span>
              <NumberField
                className={`${NUM} w-full`}
                value={Math.round(vendor.buybackRate * 100)}
                min={0}
                max={200}
                onChange={(n) => patchVendor({ buybackRate: n / 100 })}
              />
            </label>
            <label className="col-span-2 block">
              <span className="text-xs text-muted">Notes</span>
              <textarea
                className={`${FIELD} min-h-[72px]`}
                value={vendor.notes}
                placeholder="Won't deal with the party until the bandits are gone."
                onChange={(e) => patchVendor({ notes: e.target.value })}
              />
            </label>
            <div className="col-span-2">
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={() => setConfirmClose(true)}
              >
                Close this shop
              </button>
              <p className="mt-1 text-[11px] text-muted">
                The shelf goes; the ledger lines stay, so the party&apos;s spend
                history still adds up.
              </p>
            </div>
          </div>
        )}
      </Modal>

      {confirmClose && (
        <ConfirmDialog
          title="Close this shop?"
          message={`${vendor.name || 'This shop'} and its ${
            vendor.stock.length
          } shelf ${vendor.stock.length === 1 ? 'line' : 'lines'} go. Past purchases stay in the ledger.`}
          confirmLabel="Close shop"
          danger
          onCancel={() => setConfirmClose(false)}
          onConfirm={() => {
            deleteVendor(vendor.id);
            setConfirmClose(false);
            onClose();
          }}
        />
      )}
    </>
  );
}

function AddWaresForm({
  currency,
  onAdd,
  onDone,
}: {
  currency: CurrencyModel;
  onAdd: (item: VendorItem) => void;
  onDone: () => void;
}) {
  const [name, setName] = useState('');
  const [priceText, setPriceText] = useState('');
  const [quantity, setQuantity] = useState<number | null>(null);
  const [category, setCategory] = useState('');
  const [error, setError] = useState<string | null>(null);

  const price = parseCoins(priceText, currency);

  const add = (keepOpen: boolean) => {
    if (!name.trim()) {
      setError('Give it a name.');
      return;
    }
    if (price === null) {
      setError('Give it a price, e.g. “15 gp”.');
      return;
    }
    onAdd({
      ...blankVendorItem(name.trim(), Math.max(0, price)),
      quantity,
      category: category.trim(),
    });
    setName('');
    setPriceText('');
    setQuantity(null);
    setError(null);
    if (!keepOpen) onDone();
  };

  return (
    <div className="grid grid-cols-2 gap-2 rounded border border-border bg-panel-2 p-2">
      <label className="col-span-2 block">
        <span className="text-xs text-muted">Item</span>
        <input
          className={FIELD}
          value={name}
          autoFocus
          placeholder="Potion of healing"
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') add(true);
          }}
        />
      </label>
      <CoinInput
        label="List price"
        currency={currency}
        text={priceText}
        onText={setPriceText}
      />
      <label className="block">
        <span className="text-xs text-muted">In stock (blank = unlimited)</span>
        <NullableNumberField
          className={`${NUM} w-full`}
          value={quantity}
          min={0}
          onChange={setQuantity}
        />
      </label>
      <label className="col-span-2 block">
        <span className="text-xs text-muted">Category (optional)</span>
        <input
          className={FIELD}
          value={category}
          placeholder="Potions"
          onChange={(e) => setCategory(e.target.value)}
        />
      </label>
      {error && <p className="col-span-2 text-xs text-damage">{error}</p>}
      <div className="col-span-2 flex justify-end gap-2">
        <button type="button" className="btn btn-ghost btn-sm" onClick={onDone}>
          Done
        </button>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={() => add(true)}
        >
          Add to shelf
        </button>
      </div>
    </div>
  );
}

function LedgerRow({
  entry,
  currency,
  onUndo,
}: {
  entry: LedgerEntry;
  currency: CurrencyModel;
  onUndo: () => void;
}) {
  const when = new Date(entry.at).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  return (
    <li className="flex items-start gap-2 rounded px-1.5 py-1 hover:bg-panel-2">
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm text-text">
          {entry.kind === 'buy' ? 'Bought' : 'Sold'}{' '}
          {entry.quantity > 1 ? `${entry.quantity}× ` : ''}
          {entry.itemName}
        </div>
        <div className="truncate text-[11px] text-muted">
          {entry.buyerName} · session {entry.sessionNumber} · {when}
          {entry.note && ` · ${entry.note}`}
        </div>
      </div>
      <span
        className={`shrink-0 font-mono-stats text-sm tabular-nums ${
          entry.kind === 'buy' ? 'text-accent' : 'text-heal'
        }`}
      >
        {entry.kind === 'buy' ? '−' : '+'}
        {formatCoins(entry.totalCp, currency)}
      </span>
      {/*
        Always on screen, not revealed on hover: correcting a mis-rung sale is
        the ledger's whole corrective action, and a phone has no hover.
      */}
      <button
        type="button"
        className="btn btn-ghost btn-sm shrink-0 text-muted hover:text-damage"
        title="Take this line back out — puts the shelf and the totals back"
        onClick={onUndo}
      >
        Undo
      </button>
    </li>
  );
}
