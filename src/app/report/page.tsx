'use client';
// One row per project, shaped like the tracking sheet: address, supervisor, invoice, contract
// date and amount, change orders, actual cost, actual start, days waiting, payments, closing.
import Breadcrumb from '@/components/Breadcrumb';
import { Fragment, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { supabase } from '@/lib/supabase';
import { money } from '@/lib/calc';
import type { Job, Payment } from '@/lib/types';

type Total = { id: string; started: string | null; contract: number; contract_total: number; actual: number };
type Pay = Pick<Payment, 'job_id' | 'date' | 'amount' | 'hst' | 'method' | 'kind'>;
type R = {
  id: string; ref: string | null; name: string; address: string; supervisor: string; designer: string; designerExt: boolean; invoice: string;
  signed: string | null; amount: number; cos: number; actual: number; start: string | null; closed: string | null;
  waiting: number | null; waitingSoFar: boolean; pays: Pay[]; received: number; status: Status;
};
type Status = 'waiting' | 'running' | 'closed';
const STATUS: { id: Status | 'all'; label: string }[] = [{ id: 'all', label: 'All' }, { id: 'waiting', label: 'Waiting to start' }, { id: 'running', label: 'Running' }, { id: 'closed', label: 'Closed' }];

const DAY = 86400000;
const local = (d: string) => { const [y, m, day] = d.split('-').map(Number); return new Date(y, m - 1, day); };
const fmt = (d: string | null | undefined) => (d ? local(d).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric' }) : '');
const days = (a: string, b: Date) => Math.round((+b - +local(a)) / DAY);
const csvCell = (v: unknown) => { const t = v == null ? '' : String(v); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
const payTag = (p: Pay) => [p.method === 'cash' ? 'cash' : '', Number(p.hst) ? '' : 'no HST'].filter(Boolean).join(' · ');

export default function Report() {
  const [rows, setRows] = useState<R[] | null>(null);
  const [err, setErr] = useState('');
  const [status, setStatus] = useState<Status | 'all'>('all');
  const [year, setYear] = useState('all');

  useEffect(() => {
    (async () => {
      const [t, j, p] = await Promise.all([
        supabase.from('job_totals').select('id, started, contract, contract_total, actual').not('started', 'is', null),
        supabase.from('jobs').select('*').not('started', 'is', null),
        supabase.from('payments').select('job_id, date, amount, hst, method, kind').order('date').order('created_at'),
      ]);
      const e = t.error || j.error; if (e) { setErr(e.message); setRows([]); return; }
      if (p.error) setErr('Payments are not set up yet: run supabase/add-payments.sql in Supabase.');
      const tot = new Map(((t.data || []) as Total[]).map(x => [x.id, x]));
      const pays = new Map<string, Pay[]>();
      for (const x of (p.data || []) as Pay[]) pays.set(x.job_id, [...(pays.get(x.job_id) || []), x]);
      const today = new Date(); today.setHours(0, 0, 0, 0);
      setRows(((j.data || []) as Job[]).map(job => {
        const tt = tot.get(job.id); const ps = pays.get(job.id) || [];
        const signed = job.contract_signed || null, start = job.start_date || null, closed = job.closed_date || null;
        return {
          id: job.id, ref: job.ref, name: job.name, address: job.site_address || '', supervisor: job.site_supervisor || '', designer: job.designer || '', designerExt: !!job.designer_external, invoice: job.invoice_no || '',
          signed, amount: Number(job.contract) || 0, cos: (Number(tt?.contract_total) || 0) - (Number(tt?.contract) || 0), actual: Number(tt?.actual) || 0,
          start, closed, waiting: signed ? days(signed, start ? local(start) : today) : null, waitingSoFar: !!signed && !start,
          pays: ps, received: ps.reduce((a, x) => a + (Number(x.amount) || 0), 0),
          status: closed ? 'closed' : start ? 'running' : 'waiting',
        };
      }));
    })();
  }, []);

  const years = useMemo(() => [...new Set((rows || []).map(r => r.signed?.slice(0, 4)).filter(Boolean) as string[])].sort().reverse(), [rows]);
  const shown = useMemo(() => (rows || [])
    .filter(r => (status === 'all' || r.status === status) && (year === 'all' || (year === 'none' ? !r.signed : r.signed?.startsWith(year))))
    .sort((a, b) => (a.signed ? 0 : 1) - (b.signed ? 0 : 1) || (b.signed || '').localeCompare(a.signed || '') || a.name.localeCompare(b.name)), [rows, status, year]);
  const nPay = Math.max(4, ...shown.map(r => r.pays.length));
  const sum = (f: (r: R) => number) => shown.reduce((a, r) => a + f(r), 0);
  const missing = shown.filter(r => !r.signed || !r.start).length;

  const download = () => {
    const head = ['Ref', 'Project', 'Project address', 'Site supervisor', 'Designer', 'Design', 'Invoice #', 'Contracted date', 'Contracted amount', 'Change orders', 'Actual cost', 'Actual start date', 'Days waiting to start',
      ...Array.from({ length: nPay }, (_, i) => [`Payment ${i + 1} date`, `Payment ${i + 1} amount`, `Payment ${i + 1} method`]).flat(), 'Total received', 'Actual closing date', 'Last payment date', 'Last payment amount'];
    const body = shown.map(r => { const last = r.pays[r.pays.length - 1]; return [r.ref, r.name, r.address, r.supervisor, r.designer, r.designer ? (r.designerExt ? 'Outsourced' : 'In-house') : '', r.invoice, r.signed, r.amount.toFixed(2), r.cos.toFixed(2), r.actual.toFixed(2), r.start, r.waiting,
      ...Array.from({ length: nPay }, (_, i) => { const p = r.pays[i]; return p ? [p.date, Number(p.amount).toFixed(2), payTag(p) || p.method] : ['', '', '']; }).flat(),
      r.received.toFixed(2), r.closed, last?.date, last ? Number(last.amount).toFixed(2) : '']; });
    const blob = new Blob([[head, ...body].map(l => l.map(csvCell).join(',')).join('\n')], { type: 'text/csv' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `project-report-${new Date().toISOString().slice(0, 10)}.csv`; a.click(); URL.revokeObjectURL(a.href);
  };

  const grp = 'th text-center border-l border-line';
  const sub = 'th border-l border-line';
  return (
    <div className="space-y-4">
      <section className="hero hero-slim"><div className="hero-head space-y-2 pt-1"><Breadcrumb items={[{ label: 'Report' }]} /><div><h1 className="hero-title">Project report</h1><p className="hero-sub">Every project with its key dates, supervisor and money</p></div></div></section>
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-auto" />
        <div className="seg-group" role="tablist" aria-label="Show">{STATUS.map(s => <button key={s.id} role="tab" aria-selected={status === s.id} onClick={() => setStatus(s.id)} className={`seg ${status === s.id ? 'seg-on' : ''}`}>{s.label}</button>)}</div>
        <label className="text-sm text-ink2 flex items-center gap-2">Signed in<select className="input w-auto" value={year} onChange={e => setYear(e.target.value)}>
          <option value="all">Any year</option>{years.map(y => <option key={y} value={y}>{y}</option>)}<option value="none">No date yet</option></select></label>
        <button className="btn" onClick={download} disabled={!shown.length}>Download CSV</button>
      </div>
      {err && <div className="card bg-warn-soft text-sm">{err}</div>}
      {rows && missing > 0 && <p className="text-sm text-ink2">{missing} project{missing > 1 ? 's are' : ' is'} missing the contract signed or actual start date. Open a project and fill in its dates under the stage bar.</p>}

      <div className="card p-0 overflow-x-auto">
        <table className="text-sm whitespace-nowrap">
          <thead className="border-b">
            <tr>
              <th className="th align-bottom sticky left-0 bg-surface z-10" rowSpan={2}>Project address</th>
              <th className="th align-bottom" rowSpan={2}>Site supervisor</th>
              <th className="th align-bottom" rowSpan={2}>Designer</th>
              <th className="th align-bottom" rowSpan={2}>Invoice #</th>
              <th className={grp} colSpan={2}>Contracted</th>
              <th className="th align-bottom text-right border-l border-line" rowSpan={2}>Change orders</th>
              <th className="th align-bottom text-right" rowSpan={2}>Actual cost</th>
              <th className="th align-bottom" rowSpan={2}>Actual start</th>
              <th className="th align-bottom text-right" rowSpan={2} title="Contract signed to actual start, or to today if not started yet">Days waiting<br />to start</th>
              {Array.from({ length: nPay }, (_, i) => <th key={i} className={grp} colSpan={2}>Payment {i + 1}</th>)}
              <th className="th align-bottom text-right border-l border-line" rowSpan={2}>Received</th>
              <th className={grp} colSpan={2}>Closing</th>
            </tr>
            <tr>
              <th className={sub}>Date</th><th className="th text-right">Amount</th>
              {Array.from({ length: nPay }, (_, i) => <Fragment key={i}><th className={sub}>Date</th><th className="th text-right">Amount</th></Fragment>)}
              <th className={sub}>Actual closing</th><th className="th text-right">Last payment</th>
            </tr>
          </thead>
          <tbody>
            {shown.map(r => { const last = r.pays[r.pays.length - 1]; return (
              <tr key={r.id} className="border-b last:border-b-0 hover:bg-hover">
                <td className="td py-2 sticky left-0 bg-surface"><Link href={`/jobs/${r.id}`} className="font-medium hover:underline">{r.address || r.name}</Link>
                  <div className="text-xs text-muted">{[r.address && r.name, r.ref].filter(Boolean).join(' · ')}</div></td>
                <td className="td">{r.supervisor || <span className="text-muted">—</span>}</td>
                <td className="td">{r.designer ? <>{r.designer}{r.designerExt && <span className="pill tone-gray ml-1.5">outsourced</span>}</> : <span className="text-muted">—</span>}</td>
                <td className="td">{r.invoice || <span className="text-muted">—</span>}</td>
                <td className="td border-l border-line tabular-nums">{fmt(r.signed) || <span className="text-muted">—</span>}</td>
                <td className="td text-right tabular-nums">{money(r.amount, 0)}</td>
                <td className="td text-right tabular-nums border-l border-line">{r.cos ? money(r.cos, 0) : <span className="text-muted">—</span>}</td>
                <td className="td text-right tabular-nums">{money(r.actual, 0)}</td>
                <td className="td tabular-nums">{fmt(r.start) || <span className="text-muted">—</span>}</td>
                <td className="td text-right tabular-nums">{r.waiting == null ? <span className="text-muted">—</span> : <span className={r.waitingSoFar ? 'text-warn' : ''} title={r.waitingSoFar ? 'Not started yet: days so far' : undefined}>{r.waiting}{r.waitingSoFar ? ' so far' : ''}</span>}</td>
                {Array.from({ length: nPay }, (_, i) => { const p = r.pays[i]; const tag = p && payTag(p); return <Fragment key={i}><td className="td border-l border-line tabular-nums">{p ? fmt(p.date) : ''}</td>
                  <td className="td text-right tabular-nums">{p && <>{money(Number(p.amount), 0)}{tag && <div className="text-[11px] text-warn">{tag}</div>}</>}</td></Fragment>; })}
                <td className="td text-right tabular-nums border-l border-line">{money(r.received, 0)}</td>
                <td className="td border-l border-line tabular-nums">{fmt(r.closed) || <span className="text-muted">—</span>}</td>
                <td className="td text-right tabular-nums">{last ? <>{money(Number(last.amount), 0)}<div className="text-[11px] text-muted">{fmt(last.date)}</div></> : <span className="text-muted">—</span>}</td>
              </tr>); })}
            {rows && !shown.length && <tr><td className="td p-6 text-muted" colSpan={12 + nPay * 2}>No projects here.</td></tr>}
            {!rows && <tr><td className="td p-6 text-muted" colSpan={12 + nPay * 2}>Loading…</td></tr>}
          </tbody>
          {shown.length > 1 && <tfoot className="border-t font-semibold"><tr>
            <td className="td sticky left-0 bg-surface">{shown.length} projects</td><td className="td" /><td className="td" /><td className="td border-l border-line" />
            <td className="td text-right tabular-nums">{money(sum(r => r.amount), 0)}</td>
            <td className="td text-right tabular-nums border-l border-line">{money(sum(r => r.cos), 0)}</td>
            <td className="td text-right tabular-nums">{money(sum(r => r.actual), 0)}</td><td className="td" /><td className="td" />
            {Array.from({ length: nPay }, (_, i) => <Fragment key={i}><td className="td border-l border-line" /><td className="td" /></Fragment>)}
            <td className="td text-right tabular-nums border-l border-line">{money(sum(r => r.received), 0)}</td><td className="td border-l border-line" /><td className="td" />
          </tr></tfoot>}
        </table>
      </div>
      <p className="text-xs text-muted">Contracted amount is before HST; change orders are issued client change orders. Payments are what was received, HST included; &ldquo;cash&rdquo; and &ldquo;no HST&rdquo; mark how each was paid. Days waiting run from the contract signed date to the actual start date, or to today if the job hasn&apos;t started.</p>
    </div>
  );
}
