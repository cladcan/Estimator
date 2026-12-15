'use client';
// The jobs list's column filters: a from / to date for Signed, Start and Closed, and a low / high
// amount for Price, Budget, Actual, Spent and Left. Closed, it shows the filters in use as chips.
import { X } from 'lucide-react';
import { DATE_COLS, NUM_COLS, activeCols, type Bound, type ColFilters, type ColKey } from '@/lib/columnFilter';

const fmtDay = (d: string) => { const [y, m, day] = d.split('-').map(Number); return new Date(y, m - 1, day).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric' }); };
const LABEL = Object.fromEntries([...DATE_COLS, ...NUM_COLS].map(c => [c.k, c.label])) as Record<ColKey, string>;
const UNIT = Object.fromEntries(NUM_COLS.map(c => [c.k, c.unit])) as Record<string, '$' | '%'>;

/** "Price $10,000 – $50,000", "Signed since Mar 1, 2026", "Left up to $0". */
function chip(k: ColKey, b: Bound) {
  const u = UNIT[k];
  const f = (v: string) => !u ? fmtDay(v) : u === '%' ? `${v.replace('%', '')}%` : /^[-$]/.test(v) ? v : `$${v}`;
  const from = b.from.trim(), to = b.to.trim();
  return `${LABEL[k]} ${from && to ? `${f(from)} – ${f(to)}` : from ? `${u ? 'at least' : 'since'} ${f(from)}` : `${u ? 'up to' : 'until'} ${f(to)}`}`;
}

export default function ColumnFilters({ value, onChange, open, onOpen, shown }: {
  value: ColFilters; onChange: (f: ColFilters) => void; open: boolean; onOpen: () => void; shown: number;
}) {
  const set = (k: ColKey, side: keyof Bound, v: string) => onChange({ ...value, [k]: { from: '', to: '', ...value[k], [side]: v } });
  const drop = (k: ColKey) => onChange(Object.fromEntries(Object.entries(value).filter(([x]) => x !== k)));
  const on = activeCols(value);
  const b = (k: ColKey) => value[k] || { from: '', to: '' };
  const count = <span className="text-xs text-muted tabular-nums">{shown} job{shown === 1 ? '' : 's'} match</span>;

  if (!open) return (
    <div className="flex flex-wrap items-center gap-1.5 px-3 py-2 border-b text-sm">
      {on.map(k => <span key={k} className="pill tone-blue inline-flex items-center gap-1">{chip(k, value[k]!)}
        <button className="hover:text-ink" onClick={() => drop(k)} aria-label={`Remove the ${LABEL[k]} filter`}><X size={12} /></button></span>)}
      <button className="btn-sm" onClick={onOpen}>Edit</button>
      <button className="btn-sm" onClick={() => onChange({})}>Clear column filters</button>
      <span className="ml-auto">{count}</span>
    </div>);

  return (
    <div className="col-filters px-3 py-3 border-b space-y-3">
      <div className="grid gap-x-5 gap-y-3 sm:grid-cols-2 lg:grid-cols-4">
        {DATE_COLS.map(c => (
          <fieldset key={c.k} className="space-y-1"><legend className="label text-[11px]! mb-1">{c.label}</legend>
            <div className="flex items-center gap-1.5 text-sm text-ink2">
              <input className="input py-1" type="date" aria-label={`${c.label} from`} value={b(c.k).from} max={b(c.k).to || undefined} onChange={e => set(c.k, 'from', e.target.value)} />
              <span>to</span>
              <input className="input py-1" type="date" aria-label={`${c.label} to`} value={b(c.k).to} min={b(c.k).from || undefined} onChange={e => set(c.k, 'to', e.target.value)} />
            </div></fieldset>))}
        {NUM_COLS.map(c => (
          <fieldset key={c.k} className="space-y-1"><legend className="label text-[11px]! mb-1">{c.label}{c.hint && <span className="normal-case tracking-normal font-normal text-muted"> · {c.hint}</span>}</legend>
            <div className="flex items-center gap-1.5 text-sm text-ink2">
              <input className="input py-1 tabular-nums" type="text" inputMode="decimal" placeholder={c.unit === '%' ? 'Min %' : 'Min $'} aria-label={`${c.label} at least`} value={b(c.k).from} onChange={e => set(c.k, 'from', e.target.value)} />
              <span>to</span>
              <input className="input py-1 tabular-nums" type="text" inputMode="decimal" placeholder={c.unit === '%' ? 'Max %' : 'Max $'} aria-label={`${c.label} at most`} value={b(c.k).to} onChange={e => set(c.k, 'to', e.target.value)} />
            </div></fieldset>))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-xs text-muted mr-auto">Leave a side empty for no limit. Type amounts as 25000, 25,000 or 25k. Estimates have no dates or actual cost, so a filter on Signed, Start, Closed, Actual, Spent or Left shows projects only.</p>
        {count}
        {on.length > 0 && <button className="btn-sm" onClick={() => onChange({})}>Clear column filters</button>}
      </div>
    </div>);
}
