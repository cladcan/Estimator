// Filters on the jobs list's columns: a date range for Signed, Start and Closed, and a low / high
// amount for Price, Budget, Actual, Spent (% of budget) and Left.

export type DateCol = 'signed' | 'start' | 'closed';
export type NumCol = 'price' | 'budget' | 'actual' | 'spent' | 'left';
export type ColKey = DateCol | NumCol;
/** from / to (or min / max) as typed; an empty side is open. Dates are "YYYY-MM-DD". */
export type Bound = { from: string; to: string };
export type ColFilters = Partial<Record<ColKey, Bound>>;

export const DATE_COLS: { k: DateCol; label: string }[] = [
  { k: 'signed', label: 'Signed' }, { k: 'start', label: 'Start' }, { k: 'closed', label: 'Closed' },
];
export const NUM_COLS: { k: NumCol; label: string; unit: '$' | '%'; hint?: string }[] = [
  { k: 'price', label: 'Price', unit: '$' }, { k: 'budget', label: 'Budget', unit: '$' }, { k: 'actual', label: 'Actual', unit: '$' },
  { k: 'spent', label: 'Spent', unit: '%', hint: '% of budget' }, { k: 'left', label: 'Left', unit: '$', hint: 'below 0 is over budget' },
];

/** What a job shows in each column. A missing value (an estimate has no dates, actual, spent or left) is null. */
export type ColValues = { signed: string | null; start: string | null; closed: string | null; price: number; budget: number; actual: number | null; spent: number | null; left: number | null };

const isSet = (b: Bound | undefined) => !!b && (!!b.from.trim() || !!b.to.trim());
/** The columns that have a from or a to. */
export const activeCols = (f: ColFilters) => (Object.keys(f) as ColKey[]).filter(k => isSet(f[k]));

/** "12,500", "$12,500", "12.5k" → 12500; anything else → null. */
export function parseAmount(s: string): number | null {
  const t = s.replace(/[$,%\s]/g, '').toLowerCase(); if (!t) return null;
  const m = /^(-?\d*\.?\d+)(k|m)?$/.exec(t); if (!m) return null;
  return Number(m[1]) * (m[2] === 'k' ? 1e3 : m[2] === 'm' ? 1e6 : 1);
}

/** Does a job pass every column filter? A job with no value in a filtered column does not. Both ends are inclusive. */
export function passes(v: ColValues, f: ColFilters): boolean {
  for (const k of activeCols(f)) {
    const b = f[k]!, x = v[k];
    if (x === null || x === undefined || x === '') return false;
    if (typeof x === 'string') {
      if (b.from && x < b.from) return false;
      if (b.to && x > b.to) return false;
    } else {
      const lo = parseAmount(b.from), hi = parseAmount(b.to);
      if (lo !== null && x < lo) return false;
      if (hi !== null && x > hi) return false;
    }
  }
  return true;
}
