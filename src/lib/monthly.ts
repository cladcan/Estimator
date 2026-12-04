// Month view for the Jobs dashboard. Pure helpers: they read the same tables the database views read,
// and only add a date filter. Nothing here writes data or changes how any total is worked out.
//
// How a month is counted:
// - Things that happen on a day (estimate created, project started, a cost, a payment) count in the month of their date.
// - Running balances (budget left, owing, holdback, still to pay) are shown as they stood at the end of the month.
// - A line's own actual counts on its actual date; a breakdown cost counts on its own date.
//   Amounts with no date can't be placed in a month, so they are left out and reported as "no date".
// - A section's "actual sub-total override" is a single figure with no date, so the month view uses the lines under it.

export type YM = string; // 'YYYY-MM'

const pad = (n: number) => String(n).padStart(2, '0');
export const ymOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
export const monthStart = (m: YM) => `${m}-01`;
export const monthEnd = (m: YM) => { const [y, mo] = m.split('-').map(Number); return `${m}-${pad(new Date(y, mo, 0).getDate())}`; };
export const monthLabel = (m: YM, opts: Intl.DateTimeFormatOptions = { month: 'long', year: 'numeric' }) => { const [y, mo] = m.split('-').map(Number); return new Date(y, mo - 1, 1).toLocaleString('en-CA', opts); };
/** The day part of a date or timestamp, as YYYY-MM-DD. */
const day = (d: string | null | undefined) => (d ? String(d).slice(0, 10) : '');
export const inMonth = (d: string | null | undefined, m: YM) => { const x = day(d); return !!x && x >= monthStart(m) && x <= monthEnd(m); };
export const byEnd = (d: string | null | undefined, m: YM) => { const x = day(d); return !!x && x <= monthEnd(m); };
export const beforeMonth = (d: string | null | undefined, m: YM) => { const x = day(d); return !!x && x < monthStart(m); };

/** Months from the first one with data up to this month, newest first. */
export function monthList(first: string | null | undefined, now = new Date()): YM[] {
  const last = ymOf(now); let m = first && /^\d{4}-\d{2}/.test(first) ? first.slice(0, 7) : last;
  if (m > last) m = last;
  const out: YM[] = [];
  for (let [y, mo] = m.split('-').map(Number); `${y}-${pad(mo)}` <= last; mo === 12 ? (y++, mo = 1) : mo++) out.push(`${y}-${pad(mo)}`);
  return out.reverse();
}
export const shiftMonth = (m: YM, by: number) => { const [y, mo] = m.split('-').map(Number); return ymOf(new Date(y, mo - 1 + by, 1)); };

// ───── Actual costs with their dates ─────
export type ActLine = { id: string; job_id: string; section_id: string; kind: string; type: string; act_amount: number | null; act_date: string | null; of_line: string | null; proj_only: boolean; budget: number | null; co_id: string | null };
export type ActCost = { line_id: string; amount: number | null; date: string | null };
export type ActSection = { id: string; co_id: string | null };
export type ActCO = { id: string; issued: string | null };
export type Entry = { job_id: string; type: string; date: string | null; amount: number };

/** The lines the database views count: items, not on an unissued change order. */
export function liveLines(lines: ActLine[], sections: ActSection[], cos: ActCO[]) {
  const secCO = new Map(sections.map(s => [s.id, s.co_id]));
  const issued = new Map(cos.map(c => [c.id, !!c.issued]));
  return lines.filter(l => { if (l.kind !== 'item') return false; const co = l.co_id || secCO.get(l.section_id) || null; return !co || issued.get(co) === true; });
}

/** Every actual amount (a line's own actual, then each breakdown cost) with the date it happened. Pre-tax, as in the totals. */
export function actualEntries(live: ActLine[], costs: ActCost[], started: Set<string>): Entry[] {
  const out: Entry[] = []; const byId = new Map(live.map(l => [l.id, l]));
  for (const l of live) if (started.has(l.job_id) && Number(l.act_amount)) out.push({ job_id: l.job_id, type: l.type, date: l.act_date, amount: Number(l.act_amount) });
  for (const c of costs) { const l = byId.get(c.line_id); if (l && started.has(l.job_id) && Number(c.amount)) out.push({ job_id: l.job_id, type: l.type, date: c.date, amount: Number(c.amount) }); }
  return out;
}
/** Budget per job and per type, from the same lines the views use. */
export function budgets(live: ActLine[]) {
  const job = new Map<string, number>(), type = new Map<string, Map<string, number>>();
  for (const l of live) {
    if (l.of_line || l.proj_only) continue; const b = Number(l.budget || 0); if (!b) continue;
    job.set(l.job_id, (job.get(l.job_id) || 0) + b);
    const t = type.get(l.job_id) || new Map<string, number>(); t.set(l.type, (t.get(l.type) || 0) + b); type.set(l.job_id, t);
  }
  return { job, type };
}
export const sumWhere = (es: Entry[], f: (e: Entry) => boolean) => es.reduce((a, e) => a + (f(e) ? e.amount : 0), 0);
