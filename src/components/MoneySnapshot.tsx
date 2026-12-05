'use client';
// Home: money received from clients, still owing, holdback held and paid to installers,
// plus a spreadsheet of every payment in and out for the bookkeeper.
import { useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, FileSpreadsheet } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { MetricCard } from '@/components/ui';
import { byEnd, inMonth, monthLabel, type YM } from '@/lib/monthly';
import { clientBalance, money, r2, toCsv } from '@/lib/calc';
import { PAY_KINDS, PAY_METHODS, COST_METHODS, type Installer, type InstallerPayment, type Payment, type Settings } from '@/lib/types';

type JobRow = { id: string; ref: string | null; name: string; client: string | null; started: string | null; contract_total: number };
type JobMoney = { id: string; tax: number | null; cash_agreed: number | null; holdback_pct: number | null; closed_date: string | null };
type CostRow = { id: string; job_id: string; name: string; date: string | null; amount: number; tax: number; method: string | null; type: string | null };

const label = (list: { id: string; label: string }[], id: string | null) => list.find(x => x.id === id)?.label || id || '';

export default function MoneySnapshot({ jobs, st, month = null }: { jobs: JobRow[]; st: Settings; month?: YM | null }) {
  const [pays, setPays] = useState<Payment[]>([]);
  const [ips, setIps] = useState<InstallerPayment[]>([]);
  const [ins, setIns] = useState<Installer[]>([]);
  const [jm, setJm] = useState<JobMoney[]>([]);
  const [ready, setReady] = useState<boolean | null>(null);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    Promise.all([
      supabase.from('payments').select('*'), supabase.from('installer_payments').select('*'), supabase.from('installers').select('*'),
      supabase.from('jobs').select('id, tax, cash_agreed, holdback_pct, closed_date'),
    ]).then(([p, ip, i, j]) => {
      if (p.error || ip.error || i.error || j.error) { setReady(false); return; }
      setPays(p.data as Payment[]); setIps(ip.data as InstallerPayment[]); setIns(i.data as Installer[]); setJm(j.data as JobMoney[]); setReady(true);
    });
  }, []);

  const s = useMemo(() => {
    const monthStart = new Date(); monthStart.setDate(1); const ms = monthStart.toISOString().slice(0, 10);
    const sum = (xs: { amount: number }[]) => r2(xs.reduce((a, x) => a + Number(x.amount || 0), 0));
    // All time: this month's flows and today's balances. A picked month: that month's flows and balances at its end.
    const flow = (d: string) => (month ? inMonth(d, month) : d >= ms);
    const asOf = (d: string | null | undefined) => (month ? byEnd(d, month) : true);
    const inM = pays.filter(p => flow(p.date)), outMonth = ips.filter(p => flow(p.date));
    const byJob = new Map(jm.map(j => [j.id, j]));
    let owing = 0, held = 0, jobsOwing = 0;
    for (const r of jobs.filter(x => x.started && asOf(x.started))) {
      const j = byJob.get(r.id); const rate = j?.tax != null && j.tax >= 0 && j.tax < 1 ? Number(j.tax) : st.tax_pct / 100;
      const b = clientBalance(Number(r.contract_total), j?.cash_agreed, rate, j?.holdback_pct, pays.filter(p => p.job_id === r.id && asOf(p.date)));
      if (!(Number(r.contract_total) > 0)) continue;
      owing += Math.max(0, b.owing); held += b.holdbackHeld; if (b.owing > 0.005) jobsOwing++;
    }
    const startedBy = new Set(jobs.filter(x => x.started && asOf(x.started)).map(x => x.id));
    const insBy = ins.filter(i => startedBy.has(i.job_id)), insIds = new Set(insBy.map(i => i.id));
    const agreed = r2(insBy.reduce((a, i) => a + Number(i.agreed || 0), 0)), paidInst = sum(ips.filter(p => insIds.has(p.installer_id) && asOf(p.date)));
    return {
      inMonth: sum(inM), inMonthCash: sum(inM.filter(p => p.method === 'cash')), inMonthCount: inM.length,
      owing: r2(owing), held: r2(held), jobsOwing,
      outMonth: sum(outMonth), outMonthCash: sum(outMonth.filter(p => p.method === 'cash')), instLeft: r2(agreed - paidInst),
    };
  }, [pays, ips, ins, jm, jobs, st, month]);

  async function exportCsv() {
    setMsg('Preparing…');
    const { data: costs, error } = await supabase.from('costs').select('id, job_id, name, date, amount, tax, method, type');
    if (error) { setMsg(error.message); return; }
    const job = new Map(jobs.map(j => [j.id, j])); const inst = new Map(ins.map(i => [i.id, i]));
    const rows: (string | number | null)[][] = [];
    for (const p of pays) { const j = job.get(p.job_id); rows.push([p.date, 'In', j?.ref ?? '', j?.name ?? '', j?.client ?? '', 'Client payment', label(PAY_KINDS, p.kind), label(PAY_METHODS, p.method), r2(Number(p.amount)), r2(Number(p.hst)), r2(Number(p.amount) - Number(p.hst)), p.ref, p.note]); }
    for (const p of ips) { const j = job.get(p.job_id); const i = inst.get(p.installer_id); rows.push([p.date, 'Out', j?.ref ?? '', j?.name ?? '', j?.client ?? '', `Installer: ${[i?.name, i?.company].filter(Boolean).join(', ')}`, 'Installer payment', label(PAY_METHODS, p.method), r2(Number(p.amount)), r2(Number(p.hst)), r2(Number(p.amount) - Number(p.hst)), p.ref, p.note]); }
    for (const c of (costs || []) as CostRow[]) { if (!c.method) continue; const j = job.get(c.job_id); rows.push([c.date, 'Out', j?.ref ?? '', j?.name ?? '', j?.client ?? '', c.name || 'Cost', c.type || 'Cost', label(COST_METHODS, c.method), r2(Number(c.amount) + Number(c.tax)), r2(Number(c.tax)), r2(Number(c.amount)), '', '']); }
    if (month) { const keep = rows.filter(r => inMonth(r[0] as string | null, month)); rows.length = 0; rows.push(...keep); }
    rows.sort((a, b) => String(a[0] || '').localeCompare(String(b[0] || '')));
    const csv = toCsv([['Date', 'In / out', 'Job #', 'Project', 'Client', 'Who / what', 'For', 'Method', 'Amount incl. HST', 'HST', 'Before HST', 'Reference', 'Note'], ...rows]);
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' }));
    a.download = month ? `cladcan-payments-${month}.csv` : `cladcan-payments-${new Date().toISOString().slice(0, 10)}.csv`; a.click(); setMsg('');
  }

  if (ready === false) return null;
  const mName = month ? monthLabel(month, { month: 'long' }) : new Date().toLocaleString('en-CA', { month: 'long' });
  const at = month ? ` at end of ${mName}` : '';
  const tiles = [
    { l: `Received in ${mName}`, v: money(s.inMonth, 0), sub: `${s.inMonthCount} payment${s.inMonthCount === 1 ? '' : 's'} · ${money(s.inMonthCash, 0)} in cash` },
    { l: `Owing on projects${at}`, v: money(s.owing, 0), sub: `${s.jobsOwing} project${s.jobsOwing === 1 ? '' : 's'} with a balance · HST included` },
    { l: `Holdback held by clients${at}`, v: money(s.held, 0) },
    { l: `Paid to installers in ${mName}`, v: money(s.outMonth, 0), sub: `${money(s.outMonthCash, 0)} in cash · ${money(s.instLeft, 0)} still to pay on agreements${at}` },
  ];
  return (
    <section className="card p-4 space-y-3" aria-label="Money in and out">
      <div className="flex flex-wrap items-center gap-2"><h2 className="section-title mr-auto flex items-center gap-2"><ArrowLeftRight size={16} className="text-muted-foreground" aria-hidden />Money in and out{month ? ` · ${mName}` : ''}</h2>{msg && <span className="text-sm text-muted-foreground" role="status">{msg}</span>}
        <button className="btn" disabled={!ready} onClick={exportCsv} title={`Every client payment, installer payment and cost with a payment method${month ? ` dated in ${mName}` : ''}, for Wave or the accountant`}><FileSpreadsheet size={15} aria-hidden />{month ? `Export ${mName} payments (CSV)` : 'Export payments (CSV)'}</button></div>
      <div className="stat-grid grid-cols-2 lg:grid-cols-4">
        {tiles.map(t => <MetricCard key={t.l} compact label={t.l} value={ready ? t.v : '…'} sub={ready ? t.sub : undefined} />)}
      </div>
    </section>
  );
}
