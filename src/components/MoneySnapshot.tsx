'use client';
// Home: money received from clients, still owing, holdback held and paid to installers,
// plus a spreadsheet of every payment in and out for the bookkeeper.
import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { clientBalance, money, r2, toCsv } from '@/lib/calc';
import { PAY_KINDS, PAY_METHODS, COST_METHODS, type Installer, type InstallerPayment, type Payment, type Settings } from '@/lib/types';

type JobRow = { id: string; ref: string | null; name: string; client: string | null; started: string | null; contract_total: number };
type JobMoney = { id: string; tax: number | null; cash_agreed: number | null; cash_no_hst?: boolean | null; holdback_pct: number | null; closed_date: string | null };
type CostRow = { id: string; job_id: string; name: string; date: string | null; amount: number; tax: number; method: string | null; type: string | null };

const label = (list: { id: string; label: string }[], id: string | null) => list.find(x => x.id === id)?.label || id || '';

export default function MoneySnapshot({ jobs, st }: { jobs: JobRow[]; st: Settings }) {
  const [pays, setPays] = useState<Payment[]>([]);
  const [ips, setIps] = useState<InstallerPayment[]>([]);
  const [ins, setIns] = useState<Installer[]>([]);
  const [jm, setJm] = useState<JobMoney[]>([]);
  const [ready, setReady] = useState<boolean | null>(null);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    Promise.all([
      supabase.from('payments').select('*'), supabase.from('installer_payments').select('*'), supabase.from('installers').select('*'),
      supabase.from('jobs').select('id, tax, cash_agreed, cash_no_hst, holdback_pct, closed_date'),
    ]).then(([p, ip, i, j]) => {
      if (p.error || ip.error || i.error || j.error) { setReady(false); return; }
      setPays(p.data as Payment[]); setIps(ip.data as InstallerPayment[]); setIns(i.data as Installer[]); setJm(j.data as JobMoney[]); setReady(true);
    });
  }, []);

  const s = useMemo(() => {
    const monthStart = new Date(); monthStart.setDate(1); const ms = monthStart.toISOString().slice(0, 10);
    const sum = (xs: { amount: number }[]) => r2(xs.reduce((a, x) => a + Number(x.amount || 0), 0));
    const inMonth = pays.filter(p => p.date >= ms), outMonth = ips.filter(p => p.date >= ms);
    const byJob = new Map(jm.map(j => [j.id, j]));
    let owing = 0, held = 0, jobsOwing = 0;
    for (const r of jobs.filter(x => x.started)) {
      const j = byJob.get(r.id); const rate = j?.tax != null && j.tax >= 0 && j.tax < 1 ? Number(j.tax) : st.tax_pct / 100;
      const b = clientBalance(Number(r.contract_total), j?.cash_agreed, rate, j?.holdback_pct, pays.filter(p => p.job_id === r.id), !!j?.cash_no_hst);
      if (!(Number(r.contract_total) > 0)) continue;
      owing += Math.max(0, b.owing); held += b.holdbackHeld; if (b.owing > 0.005) jobsOwing++;
    }
    const agreed = r2(ins.reduce((a, i) => a + Number(i.agreed || 0), 0)), paidInst = sum(ips);
    return {
      inMonth: sum(inMonth), inMonthCash: sum(inMonth.filter(p => p.method === 'cash')), inMonthCount: inMonth.length,
      owing: r2(owing), held: r2(held), jobsOwing,
      outMonth: sum(outMonth), outMonthCash: sum(outMonth.filter(p => p.method === 'cash')), instLeft: r2(agreed - paidInst),
    };
  }, [pays, ips, ins, jm, jobs, st]);

  async function exportCsv() {
    setMsg('Preparing…');
    const { data: costs, error } = await supabase.from('costs').select('id, job_id, name, date, amount, tax, method, type');
    if (error) { setMsg(error.message); return; }
    const job = new Map(jobs.map(j => [j.id, j])); const inst = new Map(ins.map(i => [i.id, i]));
    const rows: (string | number | null)[][] = [];
    for (const p of pays) { const j = job.get(p.job_id); rows.push([p.date, 'In', j?.ref ?? '', j?.name ?? '', j?.client ?? '', 'Client payment', label(PAY_KINDS, p.kind), label(PAY_METHODS, p.method), r2(Number(p.amount)), r2(Number(p.hst)), r2(Number(p.amount) - Number(p.hst)), p.ref, p.note]); }
    for (const p of ips) { const j = job.get(p.job_id); const i = inst.get(p.installer_id); rows.push([p.date, 'Out', j?.ref ?? '', j?.name ?? '', j?.client ?? '', `Installer: ${[i?.name, i?.company].filter(Boolean).join(', ')}`, 'Installer payment', label(PAY_METHODS, p.method), r2(Number(p.amount)), r2(Number(p.hst)), r2(Number(p.amount) - Number(p.hst)), p.ref, p.note]); }
    for (const c of (costs || []) as CostRow[]) { if (!c.method) continue; const j = job.get(c.job_id); rows.push([c.date, 'Out', j?.ref ?? '', j?.name ?? '', j?.client ?? '', c.name || 'Cost', c.type || 'Cost', label(COST_METHODS, c.method), r2(Number(c.amount) + Number(c.tax)), r2(Number(c.tax)), r2(Number(c.amount)), '', '']); }
    rows.sort((a, b) => String(a[0] || '').localeCompare(String(b[0] || '')));
    const csv = toCsv([['Date', 'In / out', 'Job #', 'Project', 'Client', 'Who / what', 'For', 'Method', 'Amount incl. HST', 'HST', 'Before HST', 'Reference', 'Note'], ...rows]);
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv' }));
    a.download = `cladcan-payments-${new Date().toISOString().slice(0, 10)}.csv`; a.click(); setMsg('');
  }

  if (ready === false) return null;
  const month = new Date().toLocaleString('en-CA', { month: 'long' });
  const tiles = [
    { l: `Received in ${month}`, v: money(s.inMonth, 0), sub: `${s.inMonthCount} payment${s.inMonthCount === 1 ? '' : 's'} · ${money(s.inMonthCash, 0)} in cash` },
    { l: 'Owing on projects', v: money(s.owing, 0), sub: `${s.jobsOwing} project${s.jobsOwing === 1 ? '' : 's'} with a balance · HST included` },
    { l: 'Holdback held by clients', v: money(s.held, 0) },
    { l: `Paid to installers in ${month}`, v: money(s.outMonth, 0), sub: `${money(s.outMonthCash, 0)} in cash · ${money(s.instLeft, 0)} still to pay on agreements` },
  ];
  return (
    <div className="card space-y-2">
      <div className="flex flex-wrap items-center gap-2"><h2 className="label mr-auto">Money in and out</h2>{msg && <span className="text-sm text-[var(--muted)]">{msg}</span>}
        <button className="btn" disabled={!ready} onClick={exportCsv} title="Every client payment, installer payment and cost with a payment method, for Wave or the accountant">Export payments (CSV)</button></div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
        {tiles.map(t => <div key={t.l} className="rounded-md p-3" style={{ background: 'var(--sunk)' }}>
          <div className="text-xs text-gray-600">{t.l}</div><div className="text-xl font-semibold">{ready ? t.v : '…'}</div>
          {t.sub && ready && <div className="text-[11px] text-gray-500 leading-tight mt-0.5">{t.sub}</div>}</div>)}
      </div>
    </div>
  );
}
