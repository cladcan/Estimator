'use client';
// The Jobs home filter: a project search and a date range. Both apply to the dashboard figures,
// the cost and payment log, and the jobs list.
import type { ReactNode } from 'react';
import { CalendarRange, Search, SlidersHorizontal, X } from 'lucide-react';
import { PRESETS, makeRange, rangePhrase, type Preset, type Range } from '@/lib/dashboard';

export default function DashFilter({ q, setQ, range, setRange, found, total, cols = 0, onClearCols, open = false, onToggle, chips, children }: {
  q: string; setQ: (q: string) => void; range: Range; setRange: (r: Range) => void; found: number; total: number;
  /** How many detailed filters are on: they narrow the jobs here too. */ cols?: number; onClearCols?: () => void;
  /** The detailed filters panel: open or not, the button that shows it, the chips for what's on, and the panel itself. */
  open?: boolean; onToggle?: () => void; chips?: ReactNode; children?: ReactNode;
}) {
  const pick = (p: Preset) => setRange(p === 'custom' ? { preset: 'custom', from: range.from, to: range.to } : makeRange(p));
  const on = !!q.trim() || range.preset !== 'all' || cols > 0;
  return (
    <div className="card filter-bar py-3">
    <div className="flex flex-wrap items-center gap-2">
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
      {onToggle && <button className={`btn gap-1.5 ${cols ? 'btn-on' : ''}`} aria-expanded={open} onClick={onToggle}>
        <SlidersHorizontal size={15} aria-hidden="true" />More filters{cols ? <span className="count-badge">{cols}</span> : null}</button>}
    </div>
    {(on || (cols > 0 && !open)) && <div className="flex flex-wrap items-center gap-1.5 mt-2.5 text-sm">
      {!open && chips}
      <span className="text-ink2 tabular-nums ml-auto">{q.trim() || cols ? `${found} of ${total} jobs` : `${total} jobs`} · figures {rangePhrase(range)}</span>
      <button className="btn-sm" onClick={() => { setQ(''); setRange(makeRange('all')); onClearCols?.(); }}>Clear all</button>
    </div>}
    {open && <div className="mt-3 pt-3 border-t">{children}</div>}
    </div>
  );
}
