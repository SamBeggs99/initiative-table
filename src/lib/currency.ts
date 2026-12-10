/**
 * Coin maths, in copper.
 *
 * Every price in the app is stored as a whole number of copper pieces and
 * formatted back out on the way to the screen. Storing "2.5 gp" as a float
 * and multiplying it by a haggled 1.15 is how a shop ends up charging
 * 2.8749999999999996 gold; copper is the integer the table actually uses.
 */

export interface CoinDef {
  /** As written at the table — `gp`, `sp`. */
  abbr: string;
  label: string;
  /** What one of these is worth in copper. */
  cp: number;
  /**
   * Whether a price is ever written out in this coin. Both books price goods
   * in gold, silver and copper; platinum and electrum are coins you carry,
   * not coins you quote. Printing greedily in every denomination would answer
   * `15 gp` with `1 pp 5 gp` and `150 cp` with `1 gp 1 ep` — both correct, and
   * both the wrong thing to show a DM who typed a price off a book.
   * They still parse, so a hoard written in platinum reads fine.
   */
  printed: boolean;
}

export interface CurrencyModel {
  coins: CoinDef[];
  /** The coin a bare number means, and what a zero price reads as. */
  primary: string;
}

export const DND5E_CURRENCY: CurrencyModel = {
  primary: 'gp',
  coins: [
    { abbr: 'pp', label: 'Platinum', cp: 1000, printed: false },
    { abbr: 'gp', label: 'Gold', cp: 100, printed: true },
    { abbr: 'ep', label: 'Electrum', cp: 50, printed: false },
    { abbr: 'sp', label: 'Silver', cp: 10, printed: true },
    { abbr: 'cp', label: 'Copper', cp: 1, printed: true },
  ],
};

/** Pathfinder has no electrum — the rest of the ladder is the same. */
export const PF2E_CURRENCY: CurrencyModel = {
  primary: 'gp',
  coins: [
    { abbr: 'pp', label: 'Platinum', cp: 1000, printed: false },
    { abbr: 'gp', label: 'Gold', cp: 100, printed: true },
    { abbr: 'sp', label: 'Silver', cp: 10, printed: true },
    { abbr: 'cp', label: 'Copper', cp: 1, printed: true },
  ],
};

export function coinByAbbr(
  currency: CurrencyModel,
  abbr: string,
): CoinDef | undefined {
  const key = abbr.trim().toLowerCase();
  return currency.coins.find((c) => c.abbr === key);
}

export function primaryCoin(currency: CurrencyModel): CoinDef {
  return (
    coinByAbbr(currency, currency.primary) ??
    currency.coins[currency.coins.length - 1]!
  );
}

/**
 * Read a price the way a DM types it: `15gp`, `2 gp 5 sp`, `1,200 gp`,
 * `0.5 gp`, or a bare `12` meaning twelve of the primary coin.
 *
 * Returns copper, or null when the text is not a price at all — the caller
 * decides whether that is an empty field or a typo, because those want
 * different noises.
 */
export function parseCoins(
  raw: string,
  currency: CurrencyModel,
): number | null {
  const text = raw.trim().toLowerCase().replace(/,/g, '');
  if (!text) return null;

  // Sticky scan: every character has to belong to a number-and-coin pair, so
  // prose like "ask the smith" and a typo like "50 ggp" come back null rather
  // than quietly parsing to whatever digits they happened to contain.
  const token = /(-?\d+(?:\.\d+)?)\s*([a-z]+)?\s*/y;
  let at = 0;
  let total = 0;
  let pairs = 0;

  while (at < text.length) {
    token.lastIndex = at;
    const m = token.exec(text);
    if (!m || token.lastIndex === at) return null;
    const amount = Number(m[1]);
    if (!Number.isFinite(amount)) return null;
    const coin = m[2] ? coinByAbbr(currency, m[2]) : primaryCoin(currency);
    if (!coin) return null;
    total += amount * coin.cp;
    pairs += 1;
    at = token.lastIndex;
  }

  if (pairs === 0) return null;
  return Math.round(total);
}

export interface CoinPart {
  coin: CoinDef;
  count: number;
}

/** Break copper into the printed coins, largest first. */
export function coinParts(cp: number, currency: CurrencyModel): CoinPart[] {
  const parts: CoinPart[] = [];
  let left = Math.abs(Math.round(cp));
  for (const coin of currency.coins.filter((c) => c.printed)) {
    const count = Math.floor(left / coin.cp);
    if (count > 0) {
      parts.push({ coin, count });
      left -= count * coin.cp;
    }
  }
  return parts;
}

/** `250` → `2 gp 5 sp`. Zero reads as `0 gp`, not as an empty string. */
export function formatCoins(cp: number, currency: CurrencyModel): string {
  // NaN / Infinity are bad input, not a price: read them as nothing owed.
  const rounded = Number.isFinite(cp) ? Math.round(cp) : 0;
  if (rounded === 0) return `0 ${primaryCoin(currency).abbr}`;
  const sign = rounded < 0 ? '−' : '';
  const parts = coinParts(rounded, currency);
  return (
    sign +
    parts.map((p) => `${p.count.toLocaleString()} ${p.coin.abbr}`).join(' ')
  );
}

/**
 * Apply a haggling multiplier. Rounds to whole copper and never goes
 * negative — a 0× "it's on the house" discount is free, not a refund.
 */
export function scalePrice(cp: number, multiplier: number): number {
  if (!Number.isFinite(multiplier) || multiplier < 0) {
    return Math.max(0, Math.round(cp));
  }
  return Math.max(0, Math.round(cp * multiplier));
}

/** `1.15` → `+15%`, `0.9` → `−10%`, `1` → `list price`. */
export function modifierLabel(multiplier: number): string {
  const pct = Math.round((multiplier - 1) * 100);
  if (pct === 0) return 'list price';
  return pct > 0 ? `+${pct}%` : `−${Math.abs(pct)}%`;
}
