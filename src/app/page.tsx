'use client';
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { supabase } from '@/lib/supabase';
import { countsFromInvoice, money, slug } from '@/lib/calc';
import { INVOICE_CATEGORY, INVOICE_KINDS, LINE_TYPES, PAY_KINDS, PAY_METHODS, SCOPES, type Installer, type InstallerPayment, type Invoice, type Job, type Lead, type Payment } from '@/lib/types';
import { useApp } from '@/components/AuthGate';
import { exportAll, importFile } from '@/lib/transfer';
import { dayOf, inRange, isLimited, makeRange, matches, rangePhrase, type Range } from '@/lib/dashboard';
import MoneySnapshot, { type MoneyData } from '@/components/MoneySnapshot';
import DashFilter from '@/components/DashFilter';
import ColumnFilters, { FilterChips } from '@/components/ColumnFilters';
import { activeCols, passes, type ColFilters, type ColValues } from '@/lib/columnFilter';
import ActivityLog, { type Entry } from '@/components/ActivityLog';
import { Meter, Panel, Stat } from '@/components/Panel';
import { BadgeCheck, FileText, PieChart, TriangleAlert, Wallet, Plus } from 'lucide-react';

type Row = { id: string; ref: string | null; name: string; client: string | null; estimate_no: string | null; scope: string; started: string | null; quoted: number; budget: number; actual: number; contract_total: number };
type Cat = { type: string; budget: number; actual: number };
type JobInfo = Partial<Job> & { id: string };
type SortKey = 'newest' | 'stage' | 'name' | 'signed' | 'start' | 'end' | 'price';
type CostRec = { id: string; job_id: string; name: string | null; date: string | null; amount: number; type: string | null };
type LineRec = { id: string; job_id: string; name: string | null; act_date: string | null; act_amount: number; type: string | null };

const DAY = 86400000;
const RANGE_KEY = 'home-range';
/** "2026-03-04" → "Mar 4, 2026", read as a local date (no time-zone shift). */
const fmtDate = (d: string | null | undefined) => { if (!d) return ''; const [y, m, day] = d.split('-').map(Number); return new Date(y, m - 1, day).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric' }); };
const price = (r: Row) => Number(r.started ? r.contract_total : r.quoted) || 0;
const pctStr = (v: number) => (Number.isFinite(v) ? `${v.toFixed(0)}%` : '–');
const label = (list: { id: string; label: string }[], id: string | null | undefined) => list.find(x => x.id === id)?.label || id || '';

/** Read a whole table past Supabase's 1000-row page. */
async function fetchAll<T>(build: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>): Promise<{ data: T[]; error: string | null }> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build(from, from + 999);
    if (error) return { data: out, error: error.message };
    out.push(...((data || []) as T[])); if (!data || data.length < 1000) return { data: out, error: null };
  }
}

export default function Home() {
  const { can, isOwner, settings } = useApp(); const canEdit = can('jobs', 'edit');
  const router = useRouter();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [cats, setCats] = useState<Cat[]>([]);
  /** "Inv #123" for each invoice sent to a client, to show which invoice a payment pays. */
  const [invNo, setInvNo] = useState<Map<string, string>>(new Map());
  const [info, setInfo] = useState<Map<string, JobInfo>>(new Map());
  const [money$, setMoney] = useState<MoneyData | null | false>(null);
  const [costs, setCosts] = useState<Entry[]>([]);
  const [sort, setSort] = useState<{ k: SortKey; dir: 1 | -1 }>({ k: 'newest', dir: -1 });
  const [tab, setTab] = useState<'all' | 'est' | 'proj'>('all');
  const [q, setQ] = useState('');
  const [cf, setCf] = useState<ColFilters>({});
  const [showCf, setShowCf] = useState(false);
  const [range, setRangeState] = useState<Range>(() => makeRange('all'));
  const [showNew, setShowNew] = useState(false);
  const [msg, setMsg] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [toDelete, setToDelete] = useState<Row[] | null>(null);
  const [toRename, setToRename] = useState<Row | null>(null);

  // The range picked last time comes back; a preset is worked out again from today.
  useEffect(() => {
    try { const r = JSON.parse(localStorage.getItem(RANGE_KEY) || 'null') as Range | null; if (r?.preset) setRangeState(r.preset === 'custom' ? r : makeRange(r.preset)); } catch { /* ignore */ }
  }, []);
  const setRange = (r: Range) => { setRangeState(r); try { localStorage.setItem(RANGE_KEY, JSON.stringify(r)); } catch { /* ignore */ } };

  const load = async () => {
    const [{ data: r, error }, { data: c }, j, p, ip, ins, co, li, inv] = await Promise.all([
      supabase.from('job_totals').select('*'), supabase.from('category_totals').select('*'),
      fetchAll<JobInfo>((a, b) => supabase.from('jobs').select('*').range(a, b)),
      fetchAll<Payment>((a, b) => supabase.from('payments').select('*').order('date').range(a, b)),
      fetchAll<InstallerPayment>((a, b) => supabase.from('installer_payments').select('*').order('date').range(a, b)),
      fetchAll<Installer>((a, b) => supabase.from('installers').select('*').range(a, b)),
      fetchAll<CostRec>((a, b) => supabase.from('costs').select('id, job_id, name, date, amount, type').range(a, b)),
      // Actuals typed straight on a line (no cost breakdown), e.g. imported jobs, dated by the line's actual date.
      fetchAll<LineRec>((a, b) => supabase.from('lines').select('id, job_id, name, act_date, act_amount, type').eq('kind', 'item').neq('act_amount', 0).range(a, b)),
      // Paid invoices not matched to a cost entry also count as cost (empty until add-invoice-register.sql is run).
      // Received invoices count as cost when paid; sent invoice numbers label the payments that pay them.
      fetchAll<Invoice>((a, b) => supabase.from('invoices').select('*').range(a, b)),
    ]);
    const insLabel = new Map(ins.data.map(i => [i.id, [i.name, i.company].filter(Boolean).join(', ')]));
    if (error) setMsg(error.message);
    setRows(r || []); setCats(c || []);
    setInfo(new Map(j.data.map(x => [x.id, x])));
    setMoney(p.error || ip.error || ins.error ? false : { pays: p.data, ips: ip.data, ins: ins.data });
    setInvNo(new Map((inv.error ? [] : inv.data).filter(x => x.direction === 'sent').map(x => [x.id, x.number ? `Inv #${x.number}` : 'Invoice'])));
    setCosts([
      ...co.data.map(x => ({ id: x.id, job_id: x.job_id, date: x.date, what: x.name || '', type: x.type || 'Other', amount: Number(x.amount) || 0 })),
      ...li.data.map(x => ({ id: 'l-' + x.id, job_id: x.job_id, date: x.act_date, what: x.name || '', type: x.type || 'Other', amount: Number(x.act_amount) || 0 })),
      // Every payment to an installer is a cost of the job, before HST.
      ...(ip.error ? [] : ip.data).map(x => ({ id: 'ip-' + x.id, job_id: x.job_id, date: x.date, what: `Installer: ${insLabel.get(x.installer_id) || 'installer'}`, type: 'Labour', amount: (Number(x.amount) || 0) - (Number(x.hst) || 0) })),
      ...(inv.error ? [] : inv.data).filter(countsFromInvoice).map(x => ({ id: 'inv-' + x.id, job_id: x.job_id, date: x.paid_date || x.date, what: [INVOICE_KINDS.find(k => k.id === x.kind)?.label, x.party, x.number && '#' + x.number].filter(Boolean).join(' · '), type: INVOICE_CATEGORY[x.kind] || 'Other', amount: Number(x.amount) || 0 })),
    ]);
  };
  useEffect(() => { load(); }, []);

  const all = useMemo(() => rows || [], [rows]);
  /** The day that makes a job new: contract signed, or the day it was added. Imported refs don't follow time order. */
  const newDay = (r: Row) => info.get(r.id)?.contract_signed || dayOf(info.get(r.id)?.created_at) || '';
  /** The list's order: a project by its contract signed date, an estimate by the day it was added. A project with no signed date has none. */
  const sortDay = (r: Row) => (r.started ? info.get(r.id)?.contract_signed : dayOf(info.get(r.id)?.created_at)) || '';
  /** What each row shows in its Signed … Left columns, for the column filters. Estimates have no dates or actuals. */
  const colValues = (r: Row): ColValues => {
    const j = info.get(r.id), b = Number(r.budget) || 0, a = Number(r.actual) || 0, s = !!r.started;
    return { signed: s ? j?.contract_signed || null : null, start: s ? j?.start_date || null : null, closed: s ? j?.closed_date || null : null,
      price: price(r), budget: b, actual: s ? a : null, spent: s && b ? a / b * 100 : null, left: s ? b - a : null };
  };
  const cfN = activeCols(cf).length;
  /** Jobs matching the search and the column filters: the dashboard and the list both follow them. */
  const found = useMemo(() => all.filter(r => matches({ ...info.get(r.id), ...r }, q) && (!cfN || passes(colValues(r), cf))), [all, info, q, cf, cfN]); // eslint-disable-line react-hooks/exhaustive-deps
  const foundIds = useMemo(() => new Set(found.map(r => r.id)), [found]);
  const started = useMemo(() => new Set(all.filter(r => r.started).map(r => r.id)), [all]);
  const costsIn = useMemo(() => costs.filter(e => started.has(e.job_id) && foundIds.has(e.job_id)), [costs, started, foundIds]);
  const costsR = useMemo(() => costsIn.filter(e => inRange(e.date, range)), [costsIn, range]);
  const payEntries = (xs: (Payment | InstallerPayment)[], what: (x: Payment | InstallerPayment) => string): Entry[] =>
    xs.filter(x => foundIds.has(x.job_id) && inRange(x.date, range)).map(x => ({ id: x.id, job_id: x.job_id, date: x.date, what: what(x), type: '', amount: Number(x.amount) || 0, method: label(PAY_METHODS, x.method) }));
  const insName = useMemo(() => new Map((money$ ? money$.ins : []).map(i => [i.id, [i.name, i.company].filter(Boolean).join(', ')])), [money$]);
  const paysR = money$ ? payEntries(money$.pays, x => [label(PAY_KINDS, (x as Payment).kind), (x as Payment).invoice_id && invNo.get((x as Payment).invoice_id!), x.ref].filter(Boolean).join(' · ')) : null;
  const outsR = money$ ? payEntries(money$.ips, x => insName.get((x as InstallerPayment).installer_id) || 'Installer') : null;
  /** With a date range, the list shows jobs signed or added in it, or with a cost or payment in it. */
  const active = useMemo(() => {
    if (!isLimited(range)) return null;
    const s = new Set<string>();
    for (const r of found) if (inRange(newDay(r), range)) s.add(r.id);
    for (const e of costsR) s.add(e.job_id);
    if (money$) for (const x of [...money$.pays, ...money$.ips]) if (inRange(x.date, range)) s.add(x.job_id);
    return s;
  }, [found, costsR, money$, range, info]); // eslint-disable-line react-hooks/exhaustive-deps
  const listed = useMemo(() => active ? found.filter(r => active.has(r.id)) : found, [found, active]);

  const snap = useMemo(() => snapshot(found, info, range, costsR), [found, info, range, costsR]);
  const filtered = !!q.trim() || isLimited(range) || cfN > 0;
  const catMap = new Map(cats.map(c => [LINE_TYPES.includes(c.type as never) ? c.type : 'Other', c]));
  const catR = useMemo(() => { const m = new Map<string, number>(); for (const e of costsR) { const t = LINE_TYPES.includes(e.type as never) ? e.type : 'Other'; m.set(t, (m.get(t) || 0) + e.amount); } return m; }, [costsR]);
  const catTotal = [...catR.values()].reduce((a, b) => a + b, 0);

  const shown = useMemo(() => {
    const dt = (r: Row, k: 'signed' | 'start' | 'end') => { const j = info.get(r.id); return (k === 'signed' ? j?.contract_signed : k === 'start' ? j?.start_date : j?.closed_date) || null; };
    const byStage = (a: Row, b: Row) => (a.started ? 0 : 1) - (b.started ? 0 : 1) || a.name.localeCompare(b.name);
    const cmp = (a: Row, b: Row): number => {
      const { k, dir } = sort;
      if (k === 'newest') {   // jobs with no date go last either way
        const x = sortDay(a), y = sortDay(b);
        return (x ? 0 : 1) - (y ? 0 : 1) || dir * x.localeCompare(y) || a.name.localeCompare(b.name);
      }
      if (k === 'stage') return byStage(a, b);
      if (k === 'name') return dir * a.name.localeCompare(b.name);
      if (k === 'price') return dir * (price(a) - price(b)) || byStage(a, b);
      const x = dt(a, k), y = dt(b, k);
      if (!x || !y) return (x ? 0 : 1) - (y ? 0 : 1) || byStage(a, b);   // jobs with no date go last either way
      return dir * x.localeCompare(y) || byStage(a, b);
    };
    return [...listed].filter(r => tab === 'all' || (tab === 'proj') === !!r.started).sort(cmp);
  }, [listed, tab, sort, info]); // eslint-disable-line react-hooks/exhaustive-deps
  const estN = listed.filter(r => !r.started).length, projN = listed.length - estN;
  const showDates = tab !== 'est';
  const sortBy = (k: SortKey) => setSort(s => s.k === k ? { k, dir: s.dir === 1 ? -1 : 1 } : { k, dir: k === 'name' ? 1 : -1 });
  const sortTh = (k: SortKey, label: string, cls = '') => (
    <th className={`th ${cls}`} aria-sort={sort.k === k ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}>
      <button className="uppercase tracking-[inherit] hover:text-ink" onClick={() => sortBy(k)} title={`Sort by ${label.toLowerCase()}`}>{label}{sort.k === k ? (sort.dir === 1 ? ' ↑' : ' ↓') : ''}</button></th>);
  const sortVal = `${sort.k}:${sort.dir}`;
  const SORTS: [string, string][] = [['newest:-1', 'Newest first'], ['newest:1', 'Oldest first'], ['name:1', 'Name A–Z'], ['price:-1', 'Price, high to low'], ['stage:1', 'Projects, then estimates']];
  const pickable = shown.filter(r => !r.started);
  const pickedRows = all.filter(r => picked.has(r.id) && !r.started);
  const toggle = (id: string) => setPicked(p => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const jobLite = useMemo(() => new Map(all.map(r => [r.id, { id: r.id, name: info.get(r.id)?.site_address || r.name, ref: r.ref }])), [all, info]);

  return (
    <div className="space-y-4">
      <section className="hero hero-home space-y-4">
      <div className="hero-head flex flex-wrap items-end gap-2 pt-2 pb-1">
        <div className="mr-auto"><h1 className="hero-title">Jobs</h1>
          <p className="hero-sub">{new Date().toLocaleDateString('en-CA', { weekday: 'long', month: 'long', day: 'numeric' })}</p></div>
        <span className="text-sm text-ok">{msg}</span>
        <button className="btn" onClick={async () => { setMsg('Exporting…'); try { await exportAll(); setMsg(''); } catch (e) { setMsg(String(e)); } }}>Export all data</button>
        {isOwner && <label className="btn cursor-pointer">Import data<input type="file" accept=".json" className="hidden" onChange={async e => {
          const f = e.target.files?.[0]; if (!f) return; if (!confirm(`Import ${f.name}? Records with the same id are replaced; nothing is deleted.`)) return;
          try { setMsg('Importing…'); setMsg(await importFile(f, setMsg)); load(); } catch (err) { setMsg('Import failed: ' + (err as Error).message); }
        }} /></label>}
        {canEdit && <button className="btn-primary" onClick={() => setShowNew(true)}><Plus size={16} strokeWidth={2.4} aria-hidden="true" />New estimate</button>}
      </div>

      <DashFilter q={q} setQ={setQ} range={range} setRange={setRange} found={found.length} total={all.length} cols={cfN} onClearCols={() => setCf({})}
        open={showCf} onToggle={() => setShowCf(v => !v)} chips={<FilterChips value={cf} onChange={setCf} />}>
        <ColumnFilters value={cf} onChange={setCf} />
      </DashFilter>

      {rows && rows.length === 0 && isOwner && <div className="card bg-warn-soft text-sm">The database is empty. Use <b>Import data</b> to load an export from the old hub, or start a new estimate.</div>}

      <Snapshot s={snap} range={range} />
      </section>
      <div className="grid lg:grid-cols-2 gap-3">
        <MoneySnapshot jobs={found} jobInfo={info as Map<string, Job>} data={money$} range={range} st={settings} />
        <section className="card flex flex-col">
          <header className="flex items-center gap-2.5 mb-3">
            <span className="kpi-icon hue-violet" aria-hidden="true"><PieChart size={16} strokeWidth={2.2} /></span>
            <h2 className="label mr-auto">Cost by category</h2>
            {filtered && <span className="panel-tag">{isLimited(range) ? rangePhrase(range) : 'jobs shown'}</span>}
          </header>
          <div className="grid sm:grid-cols-2 gap-x-6 gap-y-3 flex-1 content-around">
            {filtered ? LINE_TYPES.map(t => { const a = catR.get(t) || 0; const pct = catTotal ? a / catTotal * 100 : 0; return (
              <div key={t} className="text-sm"><div className="flex justify-between gap-2"><span>{t}</span><span className="text-ink2 tabular-nums">{money(a, 0)} · {pct.toFixed(0)}% of cost</span></div>
                <Meter pct={pct} hue="blue" /></div>); })
            : LINE_TYPES.map(t => { const c = catMap.get(t); const b = Number(c?.budget || 0), a = Number(c?.actual || 0); const pct = b ? a / b * 100 : a ? 100 : 0; return (
              <div key={t} className="text-sm"><div className="flex justify-between gap-2"><span>{t}</span><span className="text-ink2 tabular-nums">{money(a, 0)} <span className="text-muted">of {money(b, 0)}</span></span></div>
                <Meter pct={pct} budget /></div>); })}
          </div>
        </section>
      </div>

      {filtered && <ActivityLog costs={costsR} pays={paysR} outs={outsR} jobs={jobLite} range={range} undated={isLimited(range) ? costsIn.filter(e => !e.date).length : 0} />}

      <div className="card p-0 overflow-x-auto">
        <div className="flex flex-wrap items-center gap-2 px-3 py-2.5 border-b">
          <div className="seg-group" role="tablist" aria-label="Show">{([['all', 'All', listed.length], ['est', 'Estimates', estN], ['proj', 'Projects', projN]] as const).map(([k, l, n]) => <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`seg ${tab === k ? 'seg-on' : ''}`}>{l} <span className="text-muted tabular ml-0.5">{n}</span></button>)}</div>
          <label className="text-sm text-ink2 flex items-center gap-1.5">Sort<select className="input w-auto py-1" value={SORTS.some(s => s[0] === sortVal) ? sortVal : ''} onChange={e => { const [k, d] = e.target.value.split(':'); setSort({ k: k as SortKey, dir: Number(d) as 1 | -1 }); }}>
            {!SORTS.some(s => s[0] === sortVal) && <option value="">By column</option>}{SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
          {cfN > 0 && <span className="text-xs text-muted">{cfN} filter{cfN === 1 ? '' : 's'} on, set at the top</span>}
          {active && <span className="text-xs text-muted">Jobs signed or added {rangePhrase(range)}, or with a cost or payment in it</span>}
          <Link href="/report" className="btn-sm ml-auto">Project report →</Link>
          {canEdit && pickedRows.length > 0 && <>
            <span className="text-sm text-ink2">{pickedRows.length} selected</span>
            <button className="btn" onClick={() => setPicked(new Set())}>Clear</button>
            <button className="btn text-bad!" onClick={() => setToDelete(pickedRows)}>Delete selected…</button>
          </>}
        </div>
        <table className="w-full">
          <thead className="border-b"><tr>
            {canEdit && <th className="th w-8">{pickable.length > 0 && <input type="checkbox" aria-label="Select all estimates" checked={pickable.every(r => picked.has(r.id))} onChange={e => setPicked(e.target.checked ? new Set(pickable.map(r => r.id)) : new Set())} />}</th>}
            {sortTh('name', 'Job')}<th className="th">Stage</th>
            {showDates && <>{sortTh('signed', 'Signed')}{sortTh('start', 'Start')}{sortTh('end', 'Closed')}</>}
            {sortTh('price', 'Price', 'text-right')}<th className="th text-right">Budget</th><th className="th text-right">Actual</th><th className="th w-40">Spent</th><th className="th text-right">Left</th>{canEdit && <th className="th w-32" />}
          </tr></thead>
          <tbody>
            {shown.map(r => { const b = Number(r.budget), a = Number(r.actual), pct = b ? a / b * 100 : 0; const j = info.get(r.id); return (
              <tr key={r.id} tabIndex={0} className="row-link border-b last:border-b-0 cursor-pointer" onClick={() => router.push(`/jobs/${r.id}`)} onKeyDown={e => e.key === 'Enter' && router.push(`/jobs/${r.id}`)}>
                {canEdit && <td className="td" onClick={e => e.stopPropagation()}>{!r.started && <input type="checkbox" aria-label={`Select ${r.name}`} checked={picked.has(r.id)} onChange={() => toggle(r.id)} />}</td>}
                <td className="td py-2"><div className="font-medium">{r.name}</div><div className="text-xs text-muted">{[j?.site_address && !r.name.toLowerCase().includes(j.site_address.toLowerCase()) && j.site_address, r.client, r.ref, r.estimate_no && `Wave #${r.estimate_no}`, j?.site_supervisor && `Sup. ${j.site_supervisor}`, j?.designer && `Design ${j.designer}${j.designer_external ? ' (outsourced)' : ''}`, !r.started && j?.created_at && `added ${fmtDate(dayOf(j.created_at))}`].filter(Boolean).join(' · ')}</div></td>
                <td className="td"><span className={`pill ${r.started ? 'tone-green' : 'tone-amber'}`}>{r.started ? 'Project' : 'Estimate'}</span></td>
                {showDates && ([j?.contract_signed, j?.start_date, j?.closed_date]).map((d, i) => <td key={i} className="td whitespace-nowrap text-sm tabular-nums">{r.started ? (fmtDate(d) || <span className="text-muted">—</span>) : ''}</td>)}
                <td className="td text-right">{money(price(r), 0)}</td>
                <td className="td text-right">{money(b, 0)}</td>
                <td className="td text-right">{r.started ? money(a, 0) : '—'}</td>
                <td className="td">{r.started && <div className="flex items-center gap-2"><div className="flex-1 meter"><div className={`${pct > 100 ? 'bg-bad-bar' : pct >= 90 ? 'bg-warn-bar' : 'bg-info-bar'}`} style={{ width: `${Math.min(100, pct)}%` }} /></div><span className="text-xs w-10 text-right">{pct.toFixed(0)}%</span></div>}</td>
                <td className={`td text-right ${b - a < 0 ? 'text-bad' : ''}`}>{r.started ? (b - a < 0 ? `${money(a - b, 0)} over` : money(b - a, 0)) : ''}</td>
                {canEdit && <td className="td row-actions text-right whitespace-nowrap space-x-1" onClick={e => e.stopPropagation()}>
                  <button className="btn-sm" title={`Rename ${r.name}`} aria-label={`Rename ${r.name}`} onClick={() => setToRename(r)}>Rename</button>
                  {!r.started && <button className="btn-sm text-bad" title={`Delete ${r.name}`} aria-label={`Delete ${r.name}`} onClick={() => setToDelete([r])}>Delete</button>}</td>}
              </tr>); })}
            {rows && !shown.length && <tr><td className="td p-6 text-muted" colSpan={showDates ? 12 : 9}>{filtered || cfN ? `No jobs match the ${[q.trim() && 'search', isLimited(range) && 'dates', cfN && 'column filters'].filter(Boolean).join(' and ')}.` : 'No jobs here yet.'}</td></tr>}
          </tbody>
        </table>
      </div>
      {showNew && <NewEstimate onClose={() => setShowNew(false)} onCreated={id => router.push(`/jobs/${id}`)} />}
      {toRename && <RenameJob row={toRename} onClose={() => setToRename(null)} onDone={name => { setRows(rs => rs && rs.map(x => x.id === toRename.id ? { ...x, name } : x)); setToRename(null); }} />}
      {toDelete && <DeleteEstimates rows={toDelete} onClose={() => setToDelete(null)} onDone={() => { setToDelete(null); setPicked(new Set()); load(); }} />}
    </div>
  );
}

type Snap = ReturnType<typeof snapshot>;
/**
 * The dashboard figures for the jobs found by the search. Figures that are a state (estimates waiting,
 * projects running, budget left) are as of today; figures that happen on a day follow the range:
 * contracts won by contract signed date (or the day the project was started), new jobs by the day
 * they were added, and costs by each cost's date.
 */
function snapshot(all: Row[], info: Map<string, JobInfo>, range: Range, costsR: Entry[]) {
  const now = Date.now();
  const est = all.filter(r => !r.started), proj = all.filter(r => r.started);
  const sum = (rs: Row[], f: (r: Row) => number) => rs.reduce((a, r) => a + (Number(f(r)) || 0), 0);
  const contract = sum(proj, r => r.contract_total), budget = sum(proj, r => r.budget), actual = sum(proj, r => r.actual);
  const quotedOpen = sum(est, r => r.quoted);
  const stale = est.filter(r => { const u = info.get(r.id)?.updated_at; return u ? now - +new Date(u) > 30 * DAY : false; });
  const over = proj.filter(r => Number(r.budget) > 0 && Number(r.actual) > Number(r.budget));
  /** "15 Pine Rd, 17 Spruce Dr and 2 more", worst first. */
  const names = (rs: Row[]) => { const by = [...rs].sort((a, b) => Number(b.actual) / Number(b.budget) - Number(a.actual) / Number(a.budget)).map(r => r.name);
    return by.length > 3 ? `${by.slice(0, 3).join(', ')} and ${by.length - 3} more` : by.join(', '); };
  const oldestDay = est.map(r => dayOf(info.get(r.id)?.created_at)).filter(Boolean).sort()[0] || null;
  const oldestDays = oldestDay ? Math.max(0, Math.floor((now - +new Date(oldestDay + 'T00:00:00')) / DAY)) : null;
  const near = proj.filter(r => Number(r.budget) > 0 && Number(r.actual) >= 0.9 * Number(r.budget) && Number(r.actual) <= Number(r.budget));
  const earned = sum(proj, r => { const b = Number(r.budget); return b > 0 ? Number(r.contract_total) * Math.min(1, Number(r.actual) / b) : 0; });
  // Won in the range: by contract signed date, or the day it was started in the app when that's missing.
  const won = proj.filter(r => inRange(info.get(r.id)?.contract_signed || dayOf(r.started), range));
  const wonValue = sum(won, r => r.contract_total);
  // Profit only counts projects that have a contract price; a $0 contract would show its whole budget as a loss.
  const priced = won.filter(r => Number(r.contract_total) > 0), unpriced = won.length - priced.length;
  const pContract = sum(priced, r => r.contract_total), pBudget = sum(priced, r => r.budget);
  const added = all.filter(r => inRange(dayOf(info.get(r.id)?.created_at), range));
  const addedWon = added.filter(r => r.started).length;
  const costR = costsR.reduce((a, e) => a + e.amount, 0);
  return {
    estCount: est.length, projCount: proj.length, quotedOpen, avgQuote: est.length ? quotedOpen / est.length : 0, staleCount: stale.length,
    added: added.length, addedQuoted: sum(added, r => r.quoted), addedWon, winRate: added.length ? addedWon / added.length * 100 : NaN,
    contract, budget, actual, left: budget - actual, spentPct: budget ? actual / budget * 100 : NaN,
    wonCount: won.length, wonValue, profit: pContract - pBudget, marginPct: pContract ? (pContract - pBudget) / pContract * 100 : NaN, unpriced,
    earned, overCount: over.length, nearCount: near.length, oldestDays,
    overNames: names(over), nearNames: names(near), costR, costCount: costsR.length, limited: isLimited(range),
  };
}

function Snapshot({ s, range }: { s: Snap; range: Range }) {
  const when = rangePhrase(range), tag = s.limited ? when : undefined;
  const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;
  const earnedPct = s.contract ? s.earned / s.contract * 100 : NaN;
  return (
    <div className="grid lg:grid-cols-3 gap-3">
      <Panel icon={FileText} hue="blue" title="Sales pipeline" label="Open quotes" value={money(s.quotedOpen, 0)}
        sub={s.estCount ? `${plural(s.estCount, 'estimate')} waiting · avg ${money(s.avgQuote, 0)}` : 'No estimates waiting'}
        alert={s.staleCount > 0 && <span className="panel-alert bg-bad-soft text-bad"><TriangleAlert size={13} aria-hidden="true" />{s.staleCount} untouched for 30+ days</span>}>
        <Stat label={`Jobs added ${when}`} value={String(s.added)} note={`${money(s.addedQuoted, 0)} quoted`} />
        <Stat label="Win rate" value={pctStr(s.winRate)} note={`${s.addedWon} of ${plural(s.added, 'job')} added ${when} became projects`}>
          <Meter pct={s.winRate} hue="blue" />
        </Stat>
        {s.oldestDays !== null && <Stat label="Oldest estimate waiting" value={plural(s.oldestDays, 'day')} tone={s.oldestDays > 30 ? 'warn' : undefined} note="since it was added" />}
      </Panel>
      <Panel icon={BadgeCheck} hue="green" title="Contracts won" tag={tag} label={`Contract value won ${when}`} value={money(s.wonValue, 0)}
        sub={`${plural(s.wonCount, 'project')} by contract signed date · incl. issued change orders`}>
        <Stat label="Average contract" value={s.wonCount ? money(s.wonValue / s.wonCount, 0) : '–'} note={`across ${plural(s.wonCount, 'project')} won ${when}`} />
        <Stat label="Expected profit" value={money(s.profit, 0)} tone={s.profit < 0 ? 'bad' : 'ok'}
          note={`${pctStr(s.marginPct)} margin over budget${s.unpriced ? ` · ${s.unpriced} with no contract price left out` : ''}`} />
        {s.limited && <Stat label="Running today" value={plural(s.projCount, 'project')} note={`${money(s.contract, 0)} contract value`} />}
        <Stat label="Work done" value={money(s.earned, 0)} note={`${pctStr(earnedPct)} of ${money(s.contract, 0)} running contract value, by budget spent`}>
          <Meter pct={earnedPct} hue="green" />
        </Stat>
      </Panel>
      <Panel icon={Wallet} hue="amber" title="Budget and cost" tag={tag}
        label={s.limited ? `Cost ${when}` : 'Spent to date'} value={money(s.limited ? s.costR : s.actual, 0)}
        sub={s.limited ? `${s.costCount} cost entr${s.costCount === 1 ? 'y' : 'ies'} by date · before tax` : `${pctStr(s.spentPct)} of ${money(s.budget, 0)} budget on running projects`}
        meter={!s.limited && <Meter pct={s.spentPct} budget />}>
        {s.limited && <Stat label="Spent to date" value={money(s.actual, 0)} note={`${pctStr(s.spentPct)} of ${money(s.budget, 0)} budget on running projects`}>
          <Meter pct={s.spentPct} budget />
        </Stat>}
        <Stat label="Budget left" value={money(s.left, 0)} tone={s.left < 0 ? 'bad' : undefined} />
        <Stat label="Over budget" value={plural(s.overCount, 'project')} tone={s.overCount ? 'bad' : 'ok'} note={s.overNames || 'none over budget'} />
        <Stat label="Close to budget" value={plural(s.nearCount, 'project')} tone={s.nearCount ? 'warn' : undefined} note={`90–100% of budget spent${s.nearNames ? ` · ${s.nearNames}` : ''}`} />
      </Panel>
    </div>
  );
}

function RenameJob({ row, onClose, onDone }: { row: Row; onClose: () => void; onDone: (name: string) => void }) {
  const { email } = useApp();
  const [name, setName] = useState(row.name); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const clean = name.trim();
  const go = async () => {
    if (!clean) return setErr('The name can\'t be empty');
    if (clean === row.name) return onClose();
    setBusy(true); setErr('');
    const { error } = await supabase.from('jobs').update({ name: clean, updated_at: new Date().toISOString(), updated_by: email || null }).eq('id', row.id);
    setBusy(false); if (error) return setErr(error.message);
    onDone(clean);
  };
  return (
    <div className="dialog-backdrop fixed inset-0 flex items-start justify-center p-4 z-50" onClick={onClose}>
      <form className="dialog w-full max-w-md p-5 space-y-3 mt-20" onClick={e => e.stopPropagation()} onSubmit={e => { e.preventDefault(); go(); }}>
        <h2 className="text-lg font-semibold">Rename {row.started ? 'project' : 'estimate'}</h2>
        <label className="text-sm block">Name<input className="input" autoFocus value={name} onChange={e => setName(e.target.value)} onFocus={e => e.target.select()} /></label>
        {row.ref && <p className="text-xs text-muted">The number {row.ref} stays the same.{row.started ? ' No PIN is needed: only the name changes, not the budget.' : ''}</p>}
        {err && <p className="text-sm text-bad">{err}</p>}
        <div className="flex justify-end gap-2"><button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn-primary" disabled={busy || !clean}>{busy ? 'Saving…' : 'Rename'}</button></div>
      </form>
    </div>
  );
}

function DeleteEstimates({ rows, onClose, onDone }: { rows: Row[]; onClose: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  const go = async () => {
    setBusy(true); setErr('');
    const { error } = await supabase.from('jobs').delete().in('id', rows.map(r => r.id)).is('started', null);
    setBusy(false); if (error) return setErr(error.message);
    onDone();
  };
  return (
    <div className="dialog-backdrop fixed inset-0 flex items-start justify-center p-4 z-50" onClick={onClose}>
      <div className="dialog w-full max-w-md p-5 space-y-3 mt-20" onClick={e => e.stopPropagation()}>
        <h2 className="text-lg font-semibold text-bad">Delete {rows.length === 1 ? 'estimate' : `${rows.length} estimates`}</h2>
        <ul className="text-sm list-disc pl-5 max-h-48 overflow-y-auto">{rows.map(r => <li key={r.id}>{r.name}{r.ref ? ` · ${r.ref}` : ''}</li>)}</ul>
        <p className="text-sm text-ink2">This removes {rows.length === 1 ? 'it' : 'them'} with all sections and lines. It can&apos;t be undone. Started projects can&apos;t be deleted here.</p>
        {err && <p className="text-sm text-bad">{err}</p>}
        <div className="flex justify-end gap-2"><button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn-primary btn-danger" disabled={busy} onClick={go}>{busy ? 'Deleting…' : 'Delete permanently'}</button></div>
      </div>
    </div>
  );
}

const PHASE_ORDER = ['active', 'won', 'parked', 'lost'];
function NewEstimate({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const { settings } = useApp();
  const [leads, setLeads] = useState<Lead[]>([]); const [q, setQ] = useState(''); const [lead, setLead] = useState<Lead | null>(null);
  const [f, setF] = useState({ name: '', client: '', estimate_no: '', scope: 'supply_install' });
  const [err, setErr] = useState(''); const [syncing, setSyncing] = useState(false);
  const loadLeads = async () => setLeads((await supabase.from('leads').select('*')).data || []);
  const sync = async () => {
    setSyncing(true); setErr('');
    const { data: s } = await supabase.auth.getSession();
    const r = await fetch('/api/monday', { headers: { Authorization: `Bearer ${s.session?.access_token}` } });
    if (!r.ok) setErr((await r.json().catch(() => ({ error: r.statusText }))).error); else await loadLeads();
    setSyncing(false);
  };
  useEffect(() => { loadLeads(); }, []);
  const rank = (p: string | null) => { const i = PHASE_ORDER.findIndex(k => (p || '').toLowerCase().includes(k)); return i < 0 ? 0 : i; };
  const list = leads.filter(l => [l.name, l.client, l.phase].join(' ').toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => rank(a.phase) - rank(b.phase) || (b.updated_at || '').localeCompare(a.updated_at || '')).slice(0, 40);
  const pick = (l: Lead) => { setLead(l); setF({ ...f, name: (l.name || '').replace(/^\d+\s*-\s*/, '').replace(/[\s,-]+(ON|QC|BC|AB|MB|SK|NS|NB|NL|PE)$/i, '').trim(), client: l.client || '' }); };

  const create = async () => {
    if (!f.name.trim()) return setErr('Job name is required');
    const { data: ref, error: e1 } = await supabase.rpc('next_job_ref'); if (e1) return setErr(e1.message);
    const id = `${slug(f.name)}-${Date.now().toString(36).slice(-4)}`;
    const { error } = await supabase.from('jobs').insert({
      id, ref, name: f.name.trim(), client: f.client || null, estimate_no: f.estimate_no || null, scope: f.scope,
      monday_id: lead?.id || null, monday_url: lead?.url || null, monday_contact_id: lead?.contact_id || null, drive: lead?.drive || null,
      pr: { m: settings.markup_pct, t: settings.contingency_pct, c: settings.commission_pct, cm: 'pct', d: null, dm: 'pct', sf: null, x: [] },
    });
    if (error) return setErr(error.message);
    onCreated(id);
  };
  return (
    <div className="dialog-backdrop fixed inset-0 flex items-start justify-center p-4 z-50 overflow-y-auto" onClick={onClose}>
      <div className="dialog w-full max-w-2xl p-5 space-y-3 mt-10" onClick={e => e.stopPropagation()}>
        <h2 className="text-lg font-semibold">New estimate</h2>
        <div className="flex gap-2"><input className="input" placeholder="Search monday leads by name, client or phase" value={q} onChange={e => setQ(e.target.value)} />
          <button className="btn" onClick={sync} disabled={syncing}>{syncing ? 'Refreshing…' : '↻ Refresh'}</button></div>
        <div className="max-h-48 overflow-y-auto border rounded divide-y">
          {list.map(l => <button key={l.id} onClick={() => pick(l)} className={`block w-full text-left px-2 py-1 text-sm hover:bg-hover ${lead?.id === l.id ? 'bg-accent-soft' : ''}`}>
            <span className="font-medium">{l.name}</span> <span className="text-muted">· {l.client} · {l.phase}</span></button>)}
          {!list.length && <div className="p-2 text-sm text-muted">No leads loaded. Refresh to pull the monday Jobs board, or type the details below.</div>}
        </div>
        <div className="grid sm:grid-cols-2 gap-3">
          <label className="text-sm">Job name *<input className="input" value={f.name} onChange={e => setF({ ...f, name: e.target.value })} /></label>
          <label className="text-sm">Client<input className="input" value={f.client} onChange={e => setF({ ...f, client: e.target.value })} /></label>
          <label className="text-sm">Wave estimate #<input className="input" value={f.estimate_no} onChange={e => setF({ ...f, estimate_no: e.target.value })} /></label>
          <label className="text-sm">Scope<select className="input" value={f.scope} onChange={e => setF({ ...f, scope: e.target.value })}>{SCOPES.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}</select></label>
        </div>
        {err && <p className="text-sm text-bad">{err}</p>}
        <div className="flex justify-end gap-2"><button className="btn" onClick={onClose}>Cancel</button><button className="btn-primary" onClick={create}>Create estimate</button></div>
      </div>
    </div>
  );
}
