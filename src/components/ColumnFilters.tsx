'use client';
// The Jobs home's detailed filters, shown under the search bar at the top of the page: a from / to
// date for Signed, Start and Closed, and a low / high amount for Price, Budget, Actual, Spent and Left.
// They narrow the dashboard figures and the jobs list together. Closed, the filters in use show as chips.
import { X } from 'lucide-react';
import { DATE_COLS, NUM_COLS, activeCols, type Bound, type ColFilters, type ColKey } from '@/lib/columnFilter';

const fmtDay = (d: string) => { const [y, m, day] = d.split('-').map(Number); return new Date(y, m - 1, day).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric' }); };
const LABEL = Object.fromEntries([...DATE_COLS, ...NUM_COLS].map(c => [c.k, c.label])) as Record<ColKey, string>;
const UNIT = Object.fromEntries(NUM_COLS.map(c => [c.k, c.unit])) as Record<string, '$' | '%'>;
const OVER = '-0.01';

/** One-click filters. Each is an ordinary column filter, so it shows as a chip and can be edited. */
const QUICK: { l: string; k: ColKey; b: Bound }[] = [
  { l: 'Over budget', k: 'left', b: { from: '', to: OVER } },
  { l: '90%+ of budget spent', k: 'spent', b: { from: '90', to: '' } },
];

/** "Price $10,000 – $50,000", "Signed since Mar 1, 2026", "Left up to $0", "Over budget". */
export function chip(k: ColKey, b: Bound) {
  if (k === 'left' && !b.from.trim() && b.to.trim() === OVER) return 'Over budget';
  const u = UNIT[k];
  const f = (v: string) => !u ? fmtDay(v) : u === '%' ? `${v.replace('%', '')}%` : /^[-$]/.test(v) ? v : `$${v}`;
  const from = b.from.trim(), to = b.to.trim();
  return `${LABEL[k]} ${from && to ? `${f(from)} – ${f(to)}` : from ? `${u ? 'at least' : 'since'} ${f(from)}` : `${u ? 'up to' : 'until'} ${f(to)}`}`;
}

/** The chips for the filters in use, each with a remove button. */
export function FilterChips({ value, onChange }: { value: ColFilters; onChange: (f: ColFilters) => void }) {
  const drop = (k: ColKey) => onChange(Object.fromEntries(Object.entries(value).filter(([x]) => x !== k)));
  return <>{activeCols(value).map(k => <span key={k} className="pill tone-blue inline-flex items-center gap-1">{chip(k, value[k]!)}
    <button className="hover:text-ink" onClick={() => drop(k)} aria-label={`Remove the ${LABEL[k]} filter`}><X size={12} /></button></span>)}</>;
}

const GROUPS: { title: string; keys: ColKey[] }[] = [
  { title: 'Dates', keys: ['signed', 'start', 'closed'] },
  { title: 'Amounts', keys: ['price', 'budget', 'actual'] },
  { title: 'Progress', keys: ['spent', 'left'] },
];

export default function ColumnFilters({ value, onChange }: { value: ColFilters; onChange: (f: ColFilters) => void }) {
  const set = (k: ColKey, side: keyof Bound, v: string) => onChange({ ...value, [k]: { from: '', to: '', ...value[k], [side]: v } });
  const b = (k: ColKey) => value[k] || { from: '', to: '' };
  const isOn = (q: typeof QUICK[number]) => value[q.k]?.from === q.b.from && value[q.k]?.to === q.b.to;
  const toggle = (q: typeof QUICK[number]) => isOn(q) ? onChange(Object.fromEntries(Object.entries(value).filter(([x]) => x !== q.k))) : onChange({ ...value, [q.k]: q.b });

  const row = (k: ColKey) => {
    const num = NUM_COLS.find(c => c.k === k);
    const p = num ? (num.unit === '%' ? ['Min %', 'Max %'] : ['Min $', 'Max $']) : null;
    return (
      <div key={k} className="filter-row">
        <label className="text-sm text-ink2" htmlFor={`cf-${k}-from`}>{LABEL[k]}{num?.unit === '%' && num.hint && <span className="block text-[11px] text-muted leading-tight">{num.hint}</span>}</label>
        {p ? <>
          <input id={`cf-${k}-from`} className="input py-1 tabular-nums" type="text" inputMode="decimal" placeholder={p[0]} aria-label={`${LABEL[k]} at least`} value={b(k).from} onChange={e => set(k, 'from', e.target.value)} />
          <span className="text-xs text-muted">to</span>
          <input className="input py-1 tabular-nums" type="text" inputMode="decimal" placeholder={p[1]} aria-label={`${LABEL[k]} at most`} value={b(k).to} onChange={e => set(k, 'to', e.target.value)} />
        </> : <>
          <input id={`cf-${k}-from`} className="input py-1" type="date" aria-label={`${LABEL[k]} from`} value={b(k).from} max={b(k).to || undefined} onChange={e => set(k, 'from', e.target.value)} />
          <span className="text-xs text-muted">to</span>
          <input className="input py-1" type="date" aria-label={`${LABEL[k]} to`} value={b(k).to} min={b(k).from || undefined} onChange={e => set(k, 'to', e.target.value)} />
        </>}
      </div>);
  };

  return (
    <div className="filter-panel">
      <div className="flex flex-wrap items-center gap-1.5 mb-3">
        <span className="text-xs text-muted mr-1">Quick:</span>
        {QUICK.map(q => <button key={q.l} className={`chip-btn ${isOn(q) ? 'chip-btn-on' : ''}`} aria-pressed={isOn(q)} onClick={() => toggle(q)}>{q.l}</button>)}
      </div>
      <div className="grid gap-x-6 gap-y-4 md:grid-cols-3">
        {GROUPS.map(g => <div key={g.title}>
          <div className="label text-[11px]! mb-1.5">{g.title}</div>
          <div className="space-y-1.5">{g.keys.map(row)}</div>
        </div>)}
      </div>
      <p className="text-xs text-muted mt-3">Leave a side empty for no limit. Amounts can be typed as 25000, 25,000 or 25k. Estimates have no dates or actual cost, so filtering on those shows projects only. Left below 0 means over budget.</p>
    </div>);
}
