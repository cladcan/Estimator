'use client';
// Every cost, client payment and installer payment, newest first, for the jobs and dates picked.
// The date range is the same one the Jobs home uses, so the two pages stay in step.
import { Suspense, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { supabase } from '@/lib/supabase';
import type { Job } from '@/lib/types';
import { inRange, isLimited, makeRange, matches, RANGE_KEY, type Range } from '@/lib/dashboard';
import { fetchAll, loadLedger, outEntries, payEntries, type Ledger } from '@/lib/ledger';
import DashFilter from '@/components/DashFilter';
import ActivityLog from '@/components/ActivityLog';

type Row = { id: string; ref: string | null; name: string; client: string | null; estimate_no: string | null; started: string | null };

function Transactions() {
  const params = useSearchParams();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [info, setInfo] = useState<Map<string, Partial<Job>>>(new Map());
  const [led, setLed] = useState<Ledger | null>(null);
  const [err, setErr] = useState('');
  const [q, setQ] = useState(() => params.get('q') || '');
  const [range, setRangeState] = useState<Range>(() => makeRange('all'));

  useEffect(() => {
    try { const r = JSON.parse(localStorage.getItem(RANGE_KEY) || 'null') as Range | null; if (r?.preset) setRangeState(r.preset === 'custom' ? r : makeRange(r.preset)); } catch { /* ignore */ }
  }, []);
  const setRange = (r: Range) => { setRangeState(r); try { localStorage.setItem(RANGE_KEY, JSON.stringify(r)); } catch { /* ignore */ } };

  useEffect(() => {
    (async () => {
      const [t, j, l] = await Promise.all([
        supabase.from('job_totals').select('id, ref, name, client, estimate_no, started'),
        fetchAll<Partial<Job> & { id: string }>((a, b) => supabase.from('jobs').select('*').range(a, b)),
        loadLedger(),
      ]);
      if (t.error) setErr(t.error.message);
      setRows((t.data || []) as Row[]); setInfo(new Map(j.data.map(x => [x.id, x]))); setLed(l);
    })();
  }, []);

  const all = useMemo(() => rows || [], [rows]);
  const found = useMemo(() => all.filter(r => matches({ ...info.get(r.id), ...r }, q)), [all, info, q]);
  const ids = useMemo(() => new Set(found.map(r => r.id)), [found]);
  const started = useMemo(() => new Set(all.filter(r => r.started).map(r => r.id)), [all]);
  // Costs count for projects only, as on the Jobs home.
  const costsIn = useMemo(() => (led?.costs || []).filter(e => started.has(e.job_id) && ids.has(e.job_id)), [led, started, ids]);
  const costsR = useMemo(() => costsIn.filter(e => inRange(e.date, range)), [costsIn, range]);
  const pays = useMemo(() => led?.money ? payEntries(led.money.pays.filter(x => ids.has(x.job_id) && inRange(x.date, range)), led.invNo) : null, [led, ids, range]);
  const outs = useMemo(() => led?.money ? outEntries(led.money.ips.filter(x => ids.has(x.job_id) && inRange(x.date, range)), led.money.ins) : null, [led, ids, range]);
  const jobs = useMemo(() => new Map(all.map(r => [r.id, { id: r.id, name: info.get(r.id)?.site_address || r.name, ref: r.ref }])), [all, info]);

  return (
    <div className="space-y-4">
      <section className="hero hero-slim space-y-4">
        <div className="hero-head flex flex-wrap items-end gap-2 pt-2 pb-1">
          <div className="mr-auto"><h1 className="hero-title">Transactions</h1>
            <p className="hero-sub">Every cost, client payment and installer payment, newest first</p></div>
          <Link href="/" className="btn">← Jobs dashboard</Link>
        </div>
        <DashFilter q={q} setQ={setQ} range={range} setRange={setRange} found={found.length} total={all.length} />
      </section>
      {err && <div className="card text-sm text-bad">{err}</div>}
      {!led ? <div className="card text-muted">Loading…</div>
        : <ActivityLog costs={costsR} pays={pays} outs={outs} jobs={jobs} range={range} undated={isLimited(range) ? costsIn.filter(e => !e.date).length : 0} step={50} />}
    </div>
  );
}

export default function Page() { return <Suspense><Transactions /></Suspense>; }
