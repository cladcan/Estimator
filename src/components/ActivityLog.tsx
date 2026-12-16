'use client';
// Transactions page: every cost, client payment and installer payment for the jobs and dates in view, newest first.
import { useMemo, useState } from 'react';
import Link from 'next/link';
import { money } from '@/lib/calc';
import { rangePhrase, type Range } from '@/lib/dashboard';

export type Entry = { id: string; job_id: string; date: string | null; what: string; type: string; amount: number; method?: string | null };
type Kind = 'cost' | 'in' | 'out';
type JobLite = { id: string; name: string; ref: string | null };

const fmt = (d: string | null) => { if (!d) return ''; const [y, m, day] = d.split('-').map(Number); return new Date(y, m - 1, day).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric' }); };
const STEP = 25;

export default function ActivityLog({ costs, pays, outs, jobs, range, undated, step = STEP }: {
  costs: Entry[]; pays: Entry[] | null; outs: Entry[] | null; jobs: Map<string, JobLite>; range: Range; undated: number; step?: number;
}) {
  const [kind, setKind] = useState<Kind>('cost');
  const [n, setN] = useState(step);
  const tabs: [Kind, string, Entry[] | null][] = [['cost', 'Costs', costs], ['in', 'Payments in', pays], ['out', 'Paid to installers', outs]];
  const list = useMemo(() => [...(tabs.find(t => t[0] === kind)?.[2] || [])]
    .sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.amount - a.amount), [kind, costs, pays, outs]); // eslint-disable-line react-hooks/exhaustive-deps
  const total = list.reduce((a, e) => a + e.amount, 0);
  return (
    <div className="card p-0 overflow-x-auto">
      <div className="flex flex-wrap items-center gap-2 px-3 py-2.5 border-b">
        <h2 className="label mr-2">Costs and payments {rangePhrase(range)}</h2>
        <div className="seg-group" role="tablist" aria-label="Show">{tabs.filter(t => t[2]).map(([k, l, xs]) =>
          <button key={k} role="tab" aria-selected={kind === k} onClick={() => { setKind(k); setN(step); }} className={`seg seg-sm ${kind === k ? 'seg-on' : ''}`}>{l} <span className="text-muted tabular ml-0.5">{xs!.length}</span></button>)}</div>
        <span className="ml-auto text-sm font-semibold tabular-nums">{money(total, 0)}</span>
      </div>
      <table className="w-full text-sm">
        <thead className="border-b"><tr><th className="th w-32">Date</th><th className="th">Job</th><th className="th">{kind === 'cost' ? 'Item' : kind === 'in' ? 'Payment' : 'Installer'}</th><th className="th">{kind === 'cost' ? 'Category' : 'Method'}</th><th className="th text-right">{kind === 'cost' ? 'Amount (before tax)' : 'Amount (HST incl.)'}</th></tr></thead>
        <tbody>
          {list.slice(0, n).map(e => { const j = jobs.get(e.job_id); return (
            <tr key={e.id} className="border-b last:border-b-0 hover:bg-hover">
              <td className="td whitespace-nowrap tabular-nums">{fmt(e.date) || <span className="text-muted">No date</span>}</td>
              <td className="td"><Link href={`/jobs/${e.job_id}`} className="font-medium hover:underline">{j?.name || e.job_id}</Link>{j?.ref && <span className="text-xs text-muted"> · {j.ref}</span>}</td>
              <td className="td">{e.what || <span className="text-muted">—</span>}</td>
              <td className="td text-ink2">{kind === 'cost' ? e.type : e.method}</td>
              <td className="td text-right tabular-nums">{money(e.amount, 2)}</td>
            </tr>); })}
          {!list.length && <tr><td className="td p-6 text-muted" colSpan={5}>Nothing {kind === 'cost' ? 'spent' : kind === 'in' ? 'received' : 'paid out'} {rangePhrase(range)} for these jobs.</td></tr>}
        </tbody>
      </table>
      {(list.length > n || (kind === 'cost' && undated > 0)) && <div className="flex flex-wrap items-center gap-2 px-3 py-2 border-t text-sm text-ink2">
        {kind === 'cost' && undated > 0 && <span>{undated} cost{undated > 1 ? 's have' : ' has'} no date and {undated > 1 ? 'are' : 'is'} left out of a date range.</span>}
        {list.length > n && <button className="btn-sm ml-auto" onClick={() => setN(list.length)}>Show all {list.length}</button>}
      </div>}
    </div>
  );
}
