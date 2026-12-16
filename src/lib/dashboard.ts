// Date ranges and project search for the Jobs home: what the dashboard and the list are filtered by.

export type Preset = 'all' | 'month' | 'last_month' | 'quarter' | 'last_quarter' | 'year' | 'last_year' | 'custom';
/** from / to are inclusive "YYYY-MM-DD" local dates; null means open on that side. */
export type Range = { preset: Preset; from: string | null; to: string | null };

/** Where the Jobs home and the Transactions page keep the date range picked last. */
export const RANGE_KEY = 'home-range';

export const PRESETS: { id: Preset; label: string }[] = [
  { id: 'all', label: 'All time' }, { id: 'month', label: 'This month' }, { id: 'last_month', label: 'Last month' },
  { id: 'quarter', label: 'This quarter' }, { id: 'last_quarter', label: 'Last quarter' },
  { id: 'year', label: 'This year' }, { id: 'last_year', label: 'Last year' }, { id: 'custom', label: 'Custom dates' },
];

const pad = (n: number) => String(n).padStart(2, '0');
/** A Date as its local calendar day, "YYYY-MM-DD". */
export const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** A date column ("2026-03-04") or a timestamp ("2026-03-04T18:22:00Z") as a local calendar day. */
export const dayOf = (v: string | null | undefined): string | null => {
  if (!v) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  const d = new Date(v); return Number.isNaN(+d) ? null : iso(d);
};
const local = (d: string) => { const [y, m, day] = d.split('-').map(Number); return new Date(y, m - 1, day); };

/** The from / to days of a preset, counted from today. */
export function presetRange(p: Preset, today = new Date()): { from: string | null; to: string | null } {
  const y = today.getFullYear(), m = today.getMonth(), q = Math.floor(m / 3) * 3;
  const span = (a: Date, b: Date) => ({ from: iso(a), to: iso(b) });
  switch (p) {
    case 'month': return span(new Date(y, m, 1), new Date(y, m + 1, 0));
    case 'last_month': return span(new Date(y, m - 1, 1), new Date(y, m, 0));
    case 'quarter': return span(new Date(y, q, 1), new Date(y, q + 3, 0));
    case 'last_quarter': return span(new Date(y, q - 3, 1), new Date(y, q, 0));
    case 'year': return span(new Date(y, 0, 1), new Date(y, 11, 31));
    case 'last_year': return span(new Date(y - 1, 0, 1), new Date(y - 1, 11, 31));
    default: return { from: null, to: null };
  }
}
export const makeRange = (p: Preset, today = new Date()): Range => ({ preset: p, ...presetRange(p, today) });

/** True when the range limits anything. "All time" (or a custom range with no dates) does not. */
export const isLimited = (r: Range) => !!(r.from || r.to);

/** Is this day inside the range? With no limit everything is, even a missing date; with a limit a missing date is not. */
export function inRange(day: string | null | undefined, r: Range): boolean {
  if (!isLimited(r)) return true;
  const d = dayOf(day); if (!d) return false;
  return (!r.from || d >= r.from) && (!r.to || d <= r.to);
}

const fmt = (d: string, withYear = true) => local(d).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', ...(withYear ? { year: 'numeric' } : {}) });

/** How the range reads after a figure: "in December 2026", "in Q4 2026", "in 2026", "Mar 1 – Apr 15, 2026", "to date". */
export function rangePhrase(r: Range): string {
  if (!isLimited(r)) return 'to date';
  const { from, to } = r;
  if (from && to) {
    const a = local(from), b = local(to);
    const lastDay = new Date(b.getFullYear(), b.getMonth() + 1, 0).getDate();
    const wholeMonths = a.getDate() === 1 && b.getDate() === lastDay;
    if (wholeMonths && a.getFullYear() === b.getFullYear()) {
      if (a.getMonth() === b.getMonth()) return `in ${a.toLocaleDateString('en-CA', { month: 'long', year: 'numeric' })}`;
      if (a.getMonth() === 0 && b.getMonth() === 11) return `in ${a.getFullYear()}`;
      if (a.getMonth() % 3 === 0 && b.getMonth() === a.getMonth() + 2) return `in Q${a.getMonth() / 3 + 1} ${a.getFullYear()}`;
    }
    return `${fmt(from, a.getFullYear() !== b.getFullYear())} – ${fmt(to)}`;
  }
  return from ? `since ${fmt(from)}` : `up to ${fmt(to!)}`;
}

/** The fields a job is found by. */
export type Findable = { name: string; ref?: string | null; client?: string | null; site_address?: string | null; site_supervisor?: string | null; designer?: string | null; estimate_no?: string | null; invoice_no?: string | null };
const norm = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
/** Every word typed must appear somewhere in the job's name, address, ref, client, supervisor, designer, Wave # or invoice #. */
export function matches(j: Findable, query: string): boolean {
  const words = norm(query).split(/\s+/).filter(Boolean); if (!words.length) return true;
  const hay = norm([j.name, j.site_address, j.ref, j.client, j.site_supervisor, j.designer, j.estimate_no && `#${j.estimate_no}`, j.invoice_no && `#${j.invoice_no}`].filter(Boolean).join(' · '));
  return words.every(w => hay.includes(w));
}
