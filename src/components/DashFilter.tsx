'use client';
// The Jobs home filter: a project search and a date range. Both apply to the dashboard figures,
// the cost and payment log, and the jobs list.
import { CalendarRange, Search, X } from 'lucide-react';
import { PRESETS, makeRange, rangePhrase, type Preset, type Range } from '@/lib/dashboard';

export default function DashFilter({ q, setQ, range, setRange, found, total, cols = 0, onClearCols }: {
  q: string; setQ: (q: string) => void; range: Range; setRange: (r: Range) => void; found: number; total: number;
  /** How many column filters (on the jobs list) are on: they narrow the jobs here too. */ cols?: number; onClearCols?: () => void;
}) {
  const pick = (p: Preset) => setRange(p === 'custom' ? { preset: 'custom', from: range.from, to: range.to } : makeRange(p));
  const on = !!q.trim() || range.preset !== 'all' || cols > 0;
  return (
    <div className="card filter-bar flex flex-wrap items-center gap-2 py-3">
      <label className="relative flex-1 min-w-[240px]">
        <span className="sr-only">Search projects</span>
        <Search size={16} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted pointer-events-none" aria-hidden="true" />
        <input className="input pl-8 pr-8 py-1.5" type="text" enterKeyHint="search" placeholder="Search by address, name, ref, client, supervisor or designer" value={q} onChange={e => setQ(e.target.value)} />
        {q && <button className="absolute right-2 top-1/2 -translate-y-1/2 text-muted hover:text-ink" onClick={() => setQ('')} aria-label="Clear search"><X size={15} /></button>}
      </label>
      <label className="flex items-center gap-2 text-sm text-ink2">
        <CalendarRange size={16} className="text-muted" aria-hidden="true" /><span className="sr-only">Date range</span>
        <select className="input w-auto py-1.5" value={range.preset} onChange={e => pick(e.target.value as Preset)}>
          {PRESETS.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
        </select>
      </label>
      {range.preset === 'custom' && <div className="flex items-center gap-1.5 text-sm text-ink2">
        <input className="input w-auto py-1.5" type="date" aria-label="From" value={range.from || ''} max={range.to || undefined} onChange={e => setRange({ ...range, from: e.target.value || null })} />
        <span>to</span>
        <input className="input w-auto py-1.5" type="date" aria-label="To" value={range.to || ''} min={range.from || undefined} onChange={e => setRange({ ...range, to: e.target.value || null })} />
      </div>}
      {on && <span className="text-sm text-ink2 tabular-nums">{q.trim() || cols ? `${found} of ${total} jobs` : `${total} jobs`}{cols ? ` (${cols} column filter${cols === 1 ? '' : 's'})` : ''} · figures {rangePhrase(range)}</span>}
      {on && <button className="btn-sm" onClick={() => { setQ(''); setRange(makeRange('all')); onClearCols?.(); }}>Clear filters</button>}
    </div>
  );
}
