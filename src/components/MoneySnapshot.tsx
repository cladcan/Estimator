'use client';
// Home: money received from clients, still owing, holdback held and paid to installers,
// plus a spreadsheet of every payment in and out for the bookkeeper.
import { useMemo, useState } from 'react';
import Link from 'next/link';
import { inRange, rangePhrase, type Range } from '@/lib/dashboard';
import { supabase } from '@/lib/supabase';
import { cashPartOf, clientBalance, installerAgreed, installerBalance, money, payHst, r2, toCsv } from '@/lib/calc';
import { PAY_KINDS, PAY_METHODS, COST_METHODS, type Installer, type InstallerPayment, type Job, type Payment, type Settings } from '@/lib/types';
import { ArrowDownLeft, ArrowUpRight, Banknote, CircleDollarSign, Download, Lock } from 'lucide-react';

type JobRow = { id: string; ref: string | null; name: string; client: string | null; started: string | null; contract_total: number };
type JobMoney = Pick<Job, 'id' | 'tax' | 'cash_agreed' | 'cash_all' | 'holdback_pct'>;
type CostRow = { id: string; job_id: string; name: string; date: string | null; amount: number; tax: number; method: string | null; type: string | null };

const label = (list: { id: string; label: string }[], id: string | null) => list.find(x => x.id === id)?.label || id || '';

export type MoneyData = { pays: Payment[]; ips: InstallerPayment[]; ins: Installer[] };

/** Money in and out for the jobs in view: payments and installer payments inside the range, and what is owing now. */
export default function MoneySnapshot({ jobs, jobInfo, data, range, st, className = '', txHref }: { className?: string; /** Link to the full list of transactions. */ txHref?: string; jobs: JobRow[]; jobInfo: Map<string, JobMoney>; data: MoneyData | null | false; range: Range; st: Settings }) {
  const [msg, setMsg] = useState('');
  const ready = data === false ? false : data ? true : null;
  const ids = useMemo(() => new Set(jobs.map(j => j.id)), [jobs]);
  const pays = useMemo(() => (data ? data.pays : []).filter(p => ids.has(p.job_id)), [data, ids]);
  const ips = useMemo(() => (data ? data.ips : []).filter(p => ids.has(p.job_id)), [data, ids]);
  const ins = useMemo(() => (data ? data.ins : []).filter(p => ids.has(p.job_id)), [data, ids]);

  const s = useMemo(() => {
    const sum = (xs: { amount: number }[]) => r2(xs.reduce((a, x) => a + Number(x.amount || 0), 0));
    const inR = pays.filter(p => inRange(p.date, range)), outR = ips.filter(p => inRange(p.date, range));
    let owing = 0, held = 0, jobsOwing = 0;
    const rateOf = (id: string) => { const j = jobInfo.get(id); return j?.tax != null && j.tax >= 0 && j.tax < 1 ? Number(j.tax) : st.tax_pct / 100; };
    for (const r of jobs.filter(x => x.started)) {
      const j = jobInfo.get(r.id); const rate = rateOf(r.id);
      const b = clientBalance(Number(r.contract_total), j ? cashPartOf(j, Number(r.contract_total)) : 0, rate, j?.holdback_pct, pays.filter(p => p.job_id === r.id));
      if (!(Number(r.contract_total) > 0)) continue;
      owing += Math.max(0, b.owing); held += b.holdbackHeld; if (b.owing > 0.005) jobsOwing++;
    }
    const instLeft = r2(ins.reduce((a, i) => a + Math.max(0, installerBalance(installerAgreed(i, rateOf(i.job_id)), ips.filter(p => p.installer_id === i.id), rateOf(i.job_id)).left), 0));
    return {
      inR: sum(inR), inRCash: sum(inR.filter(p => p.method === 'cash')), inRCount: inR.length,
      owing: r2(owing), held: r2(held), jobsOwing,
      outR: sum(outR), outRCash: sum(outR.filter(p => p.method === 'cash')), instLeft,
    };
  }, [pays, ips, ins, jobInfo, jobs, st, range]);

  async function exportCsv() {
    setMsg('Preparing…');
    const costs: CostRow[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase.from('costs').select('id, job_id, name, date, amount, tax, method, type').range(from, from + 999);
      if (error) { setMsg(error.message); return; }
      costs.push(...(data as CostRow[])); if (data.length < 1000) break;
    }
    const job = new Map(jobs.map(j => [j.id, j])); const inst = new Map(ins.map(i => [i.id, i]));
    const rows: (string | number | null)[][] = [];
    for (const p of pays.filter(x => inRange(x.date, range))) { const j = job.get(p.job_id); rows.push([p.date, 'In', j?.ref ?? '', j?.name ?? '', j?.client ?? '', 'Client payment', label(PAY_KINDS, p.kind), label(PAY_METHODS, p.method), r2(Number(p.amount)), r2(payHst(p)), r2(Number(p.amount) - payHst(p)), p.ref, p.note]); }
    for (const p of ips.filter(x => inRange(x.date, range))) { const j = job.get(p.job_id); const i = inst.get(p.installer_id); rows.push([p.date, 'Out', j?.ref ?? '', j?.name ?? '', j?.client ?? '', `Installer: ${[i?.name, i?.company].filter(Boolean).join(', ')}`, 'Installer payment', label(PAY_METHODS, p.method), r2(Number(p.amount)), r2(payHst(p)), r2(Number(p.amount) - payHst(p)), p.ref, p.note]); }
    for (const c of costs) { if (!c.method || !ids.has(c.job_id) || !inRange(c.date, range)) continue; const j = job.get(c.job_id); rows.push([c.date, 'Out', j?.ref ?? '', j?.name ?? '', j?.client ?? '', c.name || 'Cost', c.type || 'Cost', label(COST_METHODS, c.method), r2(Number(c.amount) + Number(c.tax)), r2(Number(c.tax)), r2(Number(c.amount)), '', '']); }
    rows.sort((a, b) => String(a[0] || '').localeCompare(String(b[0] || '')));
    const csv = toCsv([['Date', 'In / out', 'Job #', 'Project', 'Client', 'Who / what', 'For', 'Method', 'Amount incl. HST', 'HST', 'Before HST', 'Reference', 'Note'], ...rows]);
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' }));
    a.download = `cladcan-payments-${new Date().toISOString().slice(0, 10)}.csv`; a.click(); setMsg('');
  }

  if (ready === false) return null;
  const when = rangePhrase(range);
  const tiles: { i: typeof Lock; l: string; v: string; sub: string; dir?: 'in' | 'out' }[] = [
    { i: ArrowDownLeft, l: `Received ${when}`, v: money(s.inR, 0), sub: `${s.inRCount} payment${s.inRCount === 1 ? '' : 's'} · ${money(s.inRCash, 0)} in cash`, dir: 'in' },
    { i: CircleDollarSign, l: 'Owing to us today', v: money(s.owing, 0), sub: `${s.jobsOwing} project${s.jobsOwing === 1 ? '' : 's'} with a balance · HST incl.` },
    { i: Lock, l: 'Holdback held today', v: money(s.held, 0), sub: 'kept back by clients' },
    { i: ArrowUpRight, l: `Paid to installers ${when}`, v: money(s.outR, 0), sub: `${money(s.outRCash, 0)} in cash · ${money(s.instLeft, 0)} still to pay`, dir: 'out' },
  ];
  return (
    <section className={`card ${className}`}>
      <header className="flex flex-wrap items-center gap-2.5 mb-3">
        <span className="kpi-icon hue-teal" aria-hidden="true"><Banknote size={16} strokeWidth={2.2} /></span>
        <h2 className="label mr-auto">Money in and out</h2>{msg && <span className="text-sm text-muted">{msg}</span>}
        {txHref && <Link href={txHref} className="btn-sm">All transactions →</Link>}
        <button className="btn-sm gap-1" disabled={!ready} onClick={exportCsv} title="Every client payment, installer payment and cost with a payment method in the jobs and dates shown, for Wave or the accountant"><Download size={13} aria-hidden="true" />Export CSV</button></header>
      <div className="money-row">
        {tiles.map(t => <div key={t.l}>
          <div className="flex items-center gap-1.5 text-sm text-ink2"><t.i size={14} className={t.dir === 'in' ? 'text-ok' : t.dir === 'out' ? 'text-bad' : 'text-muted'} aria-hidden="true" />{t.l}</div>
          <div className="money-value">{ready ? t.v : '…'}</div>
          {ready && <div className="kpi-sub">{t.sub}</div>}
        </div>)}
      </div>
    </section>
  );
}
