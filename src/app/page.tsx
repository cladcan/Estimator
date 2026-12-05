'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { PieChart, Target, TrendingUp, Wallet, CalendarDays, ChevronLeft, ChevronRight, Download, Pencil, Plus, RefreshCw, Search, Trash2, Upload } from 'lucide-react';
import { Dialog, MetricCard, ProgressBar, StatusBadge, useHotkey } from '@/components/ui';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { money, slug } from '@/lib/calc';
import { LINE_TYPES, SCOPES, type Lead } from '@/lib/types';
import { useApp } from '@/components/AuthGate';
import { exportAll, importFile } from '@/lib/transfer';
import MoneySnapshot from '@/components/MoneySnapshot';
import { actualEntries, beforeMonth, budgets, byEnd, inMonth, liveLines, monthLabel, monthList, sumWhere, type ActCO, type ActCost, type ActLine, type ActSection, type Entry, type YM } from '@/lib/monthly';

type Row = { id: string; ref: string | null; name: string; client: string | null; estimate_no: string | null; scope: string; started: string | null; quoted: number; budget: number; actual: number; contract_total: number };
type Cat = { type: string; budget: number; actual: number };

const DAY = 86400000;
const pctStr = (v: number) => (Number.isFinite(v) ? `${v.toFixed(0)}%` : '–');

export default function Home() {
  const { can, isOwner, settings } = useApp(); const canEdit = can('jobs', 'edit');
  const router = useRouter();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [cats, setCats] = useState<Cat[]>([]);
  const [dates, setDates] = useState<Map<string, Dates>>(new Map());
  const [month, setMonthState] = useState<YM | null>(null);
  const [md, setMd] = useState<MonthData | null>(null);
  const [tab, setTab] = useState<'all' | 'est' | 'proj'>('all');
  const [showNew, setShowNew] = useState(false);
  const [msg, setMsg] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [toDelete, setToDelete] = useState<Row[] | null>(null);
  const [toRename, setToRename] = useState<Row | null>(null);

  const load = async () => {
    const [{ data: r, error }, { data: c }, { data: d }] = await Promise.all([
      supabase.from('job_totals').select('*'), supabase.from('category_totals').select('*'), supabase.from('jobs').select('id, created_at, updated_at, closed_date')]);
    if (error) setMsg(error.message);
    setRows(r || []); setCats(c || []);
    setDates(new Map((d || []).map(x => [x.id as string, { created: x.created_at as string | null, updated: x.updated_at as string | null, closed: (x.closed_date as string | null) ?? null }])));
    setMd(null);
  };
  useEffect(() => { load(); }, []);
  // The month picked last time on this device.
  useEffect(() => { try { const m = localStorage.getItem('home-month'); if (m && /^\d{4}-\d{2}$/.test(m)) setMonthState(m); } catch {} }, []);
  const setMonth = (m: YM | null) => { setMonthState(m); try { if (m) localStorage.setItem('home-month', m); else localStorage.removeItem('home-month'); } catch {} };
  // Dated actuals are only needed for the month view, so they load the first time a month is picked.
  useEffect(() => {
    if (!month || md || !rows) return;
    Promise.all([
      supabase.from('lines').select('id, job_id, section_id, kind, type, act_amount, act_date, of_line, proj_only, budget, co_id'),
      supabase.from('sections').select('id, co_id'), supabase.from('change_orders').select('id, issued'), supabase.from('costs').select('line_id, amount, date'),
    ]).then(([l, s, co, c]) => {
      const err = [l, s, co, c].find(x => x.error)?.error; if (err) { setMsg(err.message); return; }
      const live = liveLines(l.data as ActLine[], s.data as ActSection[], co.data as ActCO[]);
      const started = new Set((rows || []).filter(r => r.started).map(r => r.id));
      setMd({ entries: actualEntries(live, c.data as ActCost[], started), ...budgets(live) });
    });
  }, [month, md, rows]);

  const all = useMemo(() => rows || [], [rows]);
  const snap = useMemo(() => snapshot(all, dates), [all, dates]);
  const months = useMemo(() => monthList([...dates.values()].map(x => x.created).filter(Boolean).sort()[0]), [dates]);
  const mv = useMemo(() => (month && md ? monthView(all, dates, md, month) : null), [all, dates, md, month]);
  const catMap = new Map(cats.map(c => [LINE_TYPES.includes(c.type as never) ? c.type : 'Other', c]));
  const shown = useMemo(() => [...all].filter(r => tab === 'all' || (tab === 'proj') === !!r.started)
    .sort((a, b) => (a.started ? 0 : 1) - (b.started ? 0 : 1) || a.name.localeCompare(b.name)), [all, tab]);
  const pickable = shown.filter(r => !r.started);
  const pickedRows = all.filter(r => picked.has(r.id) && !r.started);
  const toggle = (id: string) => setPicked(p => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  useHotkey('/', () => searchRef.current?.focus());
  useHotkey('n', () => setShowNew(true), canEdit);
  const qn = query.trim().toLowerCase();
  const found = qn ? shown.filter(r => [r.name, r.client, r.ref, r.estimate_no].join(' ').toLowerCase().includes(qn)) : shown;
  const meta = (r: Row) => [r.client, r.ref, r.estimate_no && `Wave #${r.estimate_no}`, SCOPES.find(s => s.id === r.scope)?.label].filter(Boolean).join(' · ');
  const open = (r: Row) => router.push(`/jobs/${r.id}`);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end gap-3">
        <div className="mr-auto"><h1 className="page-title">Jobs</h1><p className="text-sm text-muted-foreground">Estimates, projects and the money behind them.</p></div>
        {msg && <span className="text-sm text-muted-foreground" role="status">{msg}</span>}
        <div className="flex flex-wrap gap-2">
          <button className="btn" onClick={async () => { setMsg('Exporting…'); try { await exportAll(); setMsg(''); } catch (e) { setMsg(String(e)); } }}><Download size={15} aria-hidden />Export all data</button>
          {isOwner && <label className="btn cursor-pointer focus-within:outline-2 focus-within:outline-ring"><Upload size={15} aria-hidden />Import data<input type="file" accept=".json" className="sr-only" onChange={async e => {
            const f = e.target.files?.[0]; if (!f) return; if (!confirm(`Import ${f.name}? Records with the same id are replaced; nothing is deleted.`)) return;
            try { setMsg('Importing…'); setMsg(await importFile(f, setMsg)); load(); } catch (err) { setMsg('Import failed: ' + (err as Error).message); }
          }} /></label>}
          {canEdit && <button className="btn-primary" onClick={() => setShowNew(true)} title="New estimate (N)"><Plus size={16} aria-hidden />New estimate</button>}
        </div>
      </div>

      {rows && rows.length === 0 && isOwner && <div className="card bg-warn-soft border-warn/30 text-sm">The database is empty. Use <b>Import data</b> to load an export from the old hub, or start a new estimate.</div>}

      <MonthBar month={month} months={months} onChange={setMonth} loading={!!month && !md} />
      {month && !mv ? <div className="card text-sm text-muted-foreground" role="status">Loading {monthLabel(month)}…</div> : <Snapshot groups={mv ? mv.groups : allTimeGroups(snap)} />}
      <MoneySnapshot jobs={all} st={settings} month={month} />

      <section className="card" aria-labelledby="cat-h">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 mb-3"><h2 id="cat-h" className="section-title flex items-center gap-2"><PieChart size={16} className="text-muted-foreground" aria-hidden />Project cost by category</h2>
          {mv && <span className="meta">spent in {monthLabel(month!, { month: 'long' })} · bar: spent to the end of the month against budget</span>}</div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-3">
          {LINE_TYPES.map(t => {
            const c = catMap.get(t); const m = mv?.cats.get(t);
            const b = m ? m.budget : Number(c?.budget || 0), a = m ? m.toEnd : Number(c?.actual || 0); const pct = b ? a / b * 100 : a ? 100 : 0;
            return (
            <div key={t} className="text-sm space-y-1">
              <div className="flex justify-between gap-2"><span className="font-medium">{t}</span>
                {m ? <span className="num text-muted-foreground"><span className="text-foreground font-medium">{money(m.inMonth, 0)}</span> · {money(a, 0)} of {money(b, 0)}</span>
                  : <span className="num text-muted-foreground"><span className={a > b ? 'text-bad' : 'text-foreground'}>{money(a, 0)}</span> of {money(b, 0)}</span>}</div>
              <ProgressBar pct={pct} label={`${t} budget used`} /></div>); })}
        </div>
        {mv && mv.undated > 0 && <p className="meta mt-3">{money(mv.undated, 0)} of actual cost has no date, so it isn&apos;t in any month. Section &quot;actual sub-total overrides&quot; aren&apos;t dated either; the month view uses the lines under them.</p>}
      </section>

      <section className="card p-0 overflow-hidden" aria-label="Job list">
        <div className="flex flex-wrap items-center gap-2 p-2.5 border-b">
          <div className="inline-flex rounded-full bg-muted p-1" role="tablist" aria-label="Show">
            {([['all', 'All', all.length], ['est', 'Estimates', snap.estCount], ['proj', 'Projects', snap.projCount]] as const).map(([k, l, n]) =>
              <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`seg px-3 py-1 ${tab === k ? 'seg-on' : ''}`}>{l} <span className="num opacity-70">{n}</span></button>)}
          </div>
          <div className="relative flex-1 min-w-[12rem] max-w-sm">
            <Search size={15} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" aria-hidden />
            <input ref={searchRef} className="input pl-8 pr-8" type="search" placeholder="Search name, client or number" aria-label="Search jobs" value={query} onChange={e => setQuery(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') setQuery(''); }} />
            <span className="kbd absolute right-2 top-1/2 -translate-y-1/2 hidden md:inline-flex" aria-hidden>/</span>
          </div>
          {canEdit && pickedRows.length > 0 && <div className="flex items-center gap-2 ml-auto">
            <span className="text-sm text-muted-foreground">{pickedRows.length} selected</span>
            <button className="btn-ghost" onClick={() => setPicked(new Set())}>Clear</button>
            <button className="btn text-bad" onClick={() => setToDelete(pickedRows)}><Trash2 size={15} aria-hidden />Delete selected…</button>
          </div>}
        </div>

        {/* Table (tablet and up) */}
        <div className="hidden md:block overflow-x-auto">
        <table className="w-full">
          <thead className="border-b bg-muted/40"><tr>
            {canEdit && <th className="th w-10 pl-3">{pickable.length > 0 && <input type="checkbox" aria-label="Select all estimates" checked={pickable.every(r => picked.has(r.id))} onChange={e => setPicked(e.target.checked ? new Set(pickable.map(r => r.id)) : new Set())} />}</th>}
            <th className={`th ${canEdit ? '' : 'pl-3'}`}>Job</th><th className="th">Stage</th><th className="th text-right">Price</th><th className="th text-right">Budget</th><th className="th text-right">Actual</th><th className="th w-40">Spent</th><th className="th text-right">Left</th>{canEdit && <th className="th w-24"><span className="sr-only">Actions</span></th>}
          </tr></thead>
          <tbody>
            {found.map(r => { const b = Number(r.budget), a = Number(r.actual), pct = b ? a / b * 100 : 0; return (
              <tr key={r.id} tabIndex={0} className="group border-b last:border-b-0 hover:bg-hover/60 focus-visible:bg-hover/60 cursor-pointer" onClick={() => open(r)} onKeyDown={e => e.key === 'Enter' && open(r)}>
                {canEdit && <td className="td pl-3" onClick={e => e.stopPropagation()}>{!r.started && <input type="checkbox" aria-label={`Select ${r.name}`} checked={picked.has(r.id)} onChange={() => toggle(r.id)} />}</td>}
                <td className={`td py-2.5 ${canEdit ? '' : 'pl-3'}`}><div className="font-medium group-hover:text-link">{r.name}</div><div className="meta">{meta(r)}</div></td>
                <td className="td"><StatusBadge status={r.started ? 'project' : 'estimate'} /></td>
                <td className="td text-right num">{money(r.started ? Number(r.contract_total) : Number(r.quoted), 0)}</td>
                <td className="td text-right num">{money(b, 0)}</td>
                <td className="td text-right num">{r.started ? money(a, 0) : <span className="text-muted-foreground">—</span>}</td>
                <td className="td">{r.started && b > 0 && <ProgressBar pct={pct} showPct label={`${r.name} budget used`} />}</td>
                <td className={`td text-right num ${b - a < 0 ? 'text-bad font-medium' : ''}`}>{r.started ? (b - a < 0 ? `${money(a - b, 0)} over` : money(b - a, 0)) : ''}</td>
                {canEdit && <td className="td text-right whitespace-nowrap pr-2" onClick={e => e.stopPropagation()}>
                  <span className="inline-flex gap-0.5 opacity-60 group-hover:opacity-100 group-focus-within:opacity-100">
                  <button className="btn-icon" title={`Rename ${r.name}`} aria-label={`Rename ${r.name}`} onClick={() => setToRename(r)}><Pencil size={15} /></button>
                  {!r.started && <button className="btn-icon danger" title={`Delete ${r.name}`} aria-label={`Delete ${r.name}`} onClick={() => setToDelete([r])}><Trash2 size={15} /></button>}</span></td>}
              </tr>); })}
            {rows && !found.length && <tr><td className="td p-8 text-center text-muted-foreground" colSpan={9}>{qn ? `No jobs match "${query}".` : 'No jobs here yet.'}</td></tr>}
            {!rows && <tr><td className="td p-8 text-center text-muted-foreground" colSpan={9}>Loading jobs…</td></tr>}
          </tbody>
        </table>
        </div>

        {/* Cards (phones) */}
        <ul className="md:hidden divide-y">
          {found.map(r => { const b = Number(r.budget), a = Number(r.actual), pct = b ? a / b * 100 : 0; return (
            <li key={r.id} className="flex gap-3 p-3">
              {canEdit && <div className="pt-0.5 w-5 shrink-0">{!r.started && <input type="checkbox" aria-label={`Select ${r.name}`} checked={picked.has(r.id)} onChange={() => toggle(r.id)} />}</div>}
              <button className="flex-1 min-w-0 text-left space-y-1.5" onClick={() => open(r)}>
                <div className="flex items-start gap-2"><span className="font-medium leading-snug mr-auto">{r.name}</span><StatusBadge status={r.started ? 'project' : 'estimate'} /></div>
                <div className="meta">{meta(r)}</div>
                <div className="flex items-baseline justify-between gap-2 text-sm">
                  <span className="num font-semibold">{money(r.started ? Number(r.contract_total) : Number(r.quoted), 0)}</span>
                  {r.started && <span className={`num text-xs ${b - a < 0 ? 'text-bad font-medium' : 'text-muted-foreground'}`}>{b - a < 0 ? `${money(a - b, 0)} over budget` : `${money(b - a, 0)} left`}</span>}
                </div>
                {r.started && b > 0 && <ProgressBar pct={pct} showPct size="sm" label={`${r.name} budget used`} />}
              </button>
              {canEdit && <div className="flex flex-col gap-1 shrink-0">
                <button className="btn-icon" aria-label={`Rename ${r.name}`} onClick={() => setToRename(r)}><Pencil size={15} /></button>
                {!r.started && <button className="btn-icon danger" aria-label={`Delete ${r.name}`} onClick={() => setToDelete([r])}><Trash2 size={15} /></button>}</div>}
            </li>); })}
          {rows && !found.length && <li className="p-6 text-center text-sm text-muted-foreground">{qn ? `No jobs match "${query}".` : 'No jobs here yet.'}</li>}
        </ul>
      </section>
      {showNew && <NewEstimate onClose={() => setShowNew(false)} onCreated={id => router.push(`/jobs/${id}`)} />}
      {toRename && <RenameJob row={toRename} onClose={() => setToRename(null)} onDone={name => { setRows(rs => rs && rs.map(x => x.id === toRename.id ? { ...x, name } : x)); setToRename(null); }} />}
      {toDelete && <DeleteEstimates rows={toDelete} onClose={() => setToDelete(null)} onDone={() => { setToDelete(null); setPicked(new Set()); load(); }} />}
    </div>
  );
}

type Dates = { created: string | null; updated: string | null; closed: string | null };
type MonthData = { entries: Entry[]; job: Map<string, number>; type: Map<string, Map<string, number>> };

/** Every report on the page for one month. Events count in their month; balances are as they stood at the month's end. */
function monthView(all: Row[], dates: Map<string, Dates>, md: MonthData, m: YM) {
  const name = monthLabel(m, { month: 'long' }), end = `end of ${name}`;
  const sum = (rs: Row[], f: (r: Row) => number) => rs.reduce((a, r) => a + (Number(f(r)) || 0), 0);
  const created = all.filter(r => inMonth(dates.get(r.id)?.created, m));
  const createdWon = created.filter(r => r.started);
  const startedIn = all.filter(r => r.started && inMonth(r.started, m));
  const startedBy = all.filter(r => r.started && byEnd(r.started, m));
  const active = startedBy.filter(r => !beforeMonth(dates.get(r.id)?.closed, m));
  const es = md.entries;
  const actTo = (id: string, to: (d: string | null) => boolean) => sumWhere(es, e => e.job_id === id && to(e.date));
  const spentIn = sumWhere(es, e => inMonth(e.date, m));
  const jobsWithCost = new Set(es.filter(e => inMonth(e.date, m)).map(e => e.job_id)).size;
  const budgetBy = sum(startedBy, r => r.budget), actualBy = sum(startedBy, r => actTo(r.id, d => byEnd(d, m)));
  const over = startedBy.filter(r => Number(r.budget) > 0 && actTo(r.id, d => byEnd(d, m)) > Number(r.budget)).length;
  const priced = startedIn.filter(r => Number(r.contract_total) > 0), unpriced = startedIn.length - priced.length;
  const pC = sum(priced, r => r.contract_total), pB = sum(priced, r => r.budget);
  const earned = sum(startedBy, r => { const b = Number(r.budget); if (!(b > 0)) return 0;
    const to = actTo(r.id, d => byEnd(d, m)), before = actTo(r.id, d => beforeMonth(d, m));
    return Number(r.contract_total) * (Math.min(1, to / b) - Math.min(1, before / b)); });
  const quoted = sum(created, r => r.quoted);
  const pct = (a: number, b: number) => (b ? `${(a / b * 100).toFixed(0)}%` : '–');
  const groups: Group[] = [
    { title: `Sales pipeline · ${name}`, icon: Target, tiles: [
      { l: `Estimates created`, v: String(created.length), sub: `${created.length - createdWon.length} still open · ${createdWon.length} won since` },
      { l: 'Value quoted', v: money(quoted, 0), sub: created.length ? `avg ${money(quoted / created.length, 0)} per estimate` : 'no estimates this month' },
      { l: 'Win rate', v: created.length ? pct(createdWon.length, created.length) : '–', sub: `of estimates created in ${name}` },
      { l: 'Won (projects started)', v: String(startedIn.length), sub: `${money(sum(startedIn, r => r.contract_total), 0)} contract value` },
    ] },
    { title: `What we achieved · ${name}`, icon: TrendingUp, tiles: [
      { l: 'Projects started', v: String(startedIn.length), sub: startedIn.length ? `avg ${money(sum(startedIn, r => r.contract_total) / startedIn.length, 0)} contract` : undefined },
      { l: 'Contract value won', v: money(sum(startedIn, r => r.contract_total), 0), sub: 'projects started this month, with issued client change orders' },
      { l: 'Expected profit on them', v: money(pC - pB, 0), sub: `${pct(pC - pB, pC)} margin on budget${unpriced ? ` · ${unpriced} with no contract price left out` : ''}`, tone: pC - pB < 0 ? 'bad' : startedIn.length ? 'ok' : undefined },
      { l: 'Earned in the month', v: money(earned, 0), sub: 'contract × % of budget spent this month' },
    ] },
    { title: `What we spent · ${name}`, icon: Wallet, tiles: [
      { l: 'Actual cost in the month', v: money(spentIn, 0), sub: `${jobsWithCost} project${jobsWithCost === 1 ? '' : 's'} with costs · before tax` },
      { l: 'Projects active', v: String(active.length), sub: `started by the ${end}, not closed before it` },
      { l: `Budget left at ${end}`, v: money(budgetBy - actualBy, 0), sub: `${pct(actualBy, budgetBy)} of ${money(budgetBy, 0)} spent`, tone: budgetBy - actualBy < 0 ? 'bad' : undefined },
      { l: `Over budget at ${end}`, v: String(over), tone: over ? 'bad' : 'ok' },
    ] },
  ];
  // Cost by category: spent in the month, and spent to the month's end against the budget of projects started by then.
  const ids = new Set(startedBy.map(r => r.id));
  const cats = new Map<string, { inMonth: number; toEnd: number; budget: number }>();
  const key = (t: string) => (LINE_TYPES.includes(t as never) ? t : 'Other');
  for (const t of LINE_TYPES) cats.set(t, { inMonth: 0, toEnd: 0, budget: 0 });
  for (const e of es) { if (!ids.has(e.job_id)) continue; const c = cats.get(key(e.type))!; if (inMonth(e.date, m)) c.inMonth += e.amount; if (byEnd(e.date, m)) c.toEnd += e.amount; }
  for (const id of ids) for (const [t, b] of md.type.get(id) || []) cats.get(key(t))!.budget += b;
  const undated = sumWhere(es, e => !e.date);
  return { groups, cats, undated };
}

function MonthBar({ month, months, onChange, loading }: { month: YM | null; months: YM[]; onChange: (m: YM | null) => void; loading: boolean }) {
  const i = month ? months.indexOf(month) : -1;
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Report period">
      <CalendarDays size={16} className="text-muted-foreground" aria-hidden />
      <span className="text-sm font-medium">Reports for</span>
      <div className="inline-flex items-center rounded-md border bg-card">
        <button className="btn-icon rounded-r-none" aria-label="Earlier month" title="Earlier month" disabled={!month || i === months.length - 1}
          onClick={() => month && onChange(i < 0 ? months[0] : months[Math.min(months.length - 1, i + 1)])}><ChevronLeft size={16} /></button>
        <select className="bg-transparent text-sm font-medium px-2 py-1 border-x outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label="Month" value={month || ''} onChange={e => onChange(e.target.value || null)}>
          <option value="">All time (today)</option>
          {months.map(m => <option key={m} value={m}>{monthLabel(m)}</option>)}
        </select>
        <button className="btn-icon rounded-l-none" aria-label="Later month" title="Later month" disabled={!month || i <= 0} onClick={() => month && onChange(months[i - 1])}><ChevronRight size={16} /></button>
      </div>
      {!month && <button className="btn-ghost text-xs px-2 py-1" onClick={() => onChange(months[0])}>This month</button>}
      {month && <button className="btn-ghost text-xs px-2 py-1" onClick={() => onChange(null)}>Back to all time</button>}
      <span className="meta">{loading ? 'Loading…' : month ? 'Things that happened count in their month; balances are as at the end of the month.' : 'Totals as they stand today.'}</span>
    </div>
  );
}

type Snap = ReturnType<typeof snapshot>;
function snapshot(all: Row[], dates: Map<string, Dates>) {
  const now = Date.now(); const monthStart = new Date(); monthStart.setDate(1); monthStart.setHours(0, 0, 0, 0);
  const est = all.filter(r => !r.started), proj = all.filter(r => r.started);
  const sum = (rs: Row[], f: (r: Row) => number) => rs.reduce((a, r) => a + (Number(f(r)) || 0), 0);
  const contract = sum(proj, r => r.contract_total), budget = sum(proj, r => r.budget), actual = sum(proj, r => r.actual);
  // Profit only counts projects that have a contract price; a $0 contract would show its whole budget as a loss.
  const priced = proj.filter(r => Number(r.contract_total) > 0), unpriced = proj.length - priced.length;
  const pContract = sum(priced, r => r.contract_total), pBudget = sum(priced, r => r.budget);
  const quotedOpen = sum(est, r => r.quoted);
  const stale = est.filter(r => { const u = dates.get(r.id)?.updated; return u ? now - +new Date(u) > 30 * DAY : false; });
  const over = proj.filter(r => Number(r.budget) > 0 && Number(r.actual) > Number(r.budget));
  const inThisMonth = (d: string | null | undefined) => !!d && +new Date(d) >= +monthStart;
  const earned = sum(proj, r => { const b = Number(r.budget); return b > 0 ? Number(r.contract_total) * Math.min(1, Number(r.actual) / b) : 0; });
  return {
    estCount: est.length, projCount: proj.length, quotedOpen, avgQuote: est.length ? quotedOpen / est.length : 0, staleCount: stale.length,
    winRate: all.length ? proj.length / all.length * 100 : NaN,
    contract, budget, actual, left: budget - actual, spentPct: budget ? actual / budget * 100 : NaN,
    profit: pContract - pBudget, marginPct: pContract ? (pContract - pBudget) / pContract * 100 : NaN, unpriced, avgProject: proj.length ? contract / proj.length : 0,
    earned, overCount: over.length,
    newEst: all.filter(r => inThisMonth(dates.get(r.id)?.created)).length, startedMonth: proj.filter(r => inThisMonth(r.started)).length,
    wonMonth: sum(proj.filter(r => inThisMonth(r.started)), r => r.contract_total),
  };
}

type Group = { title: string; icon?: typeof TrendingUp; tiles: { l: string; v: string; sub?: string; tone?: 'bad' | 'ok' }[] };
function allTimeGroups(s: Snap): Group[] {
  const month = new Date().toLocaleString('en-CA', { month: 'long' });
  return [
    { title: 'Sales pipeline', icon: Target, tiles: [
      { l: 'Estimates waiting', v: String(s.estCount), sub: s.staleCount ? `${s.staleCount} untouched for 30+ days` : 'all touched in the last 30 days', tone: s.staleCount ? 'bad' : undefined },
      { l: 'Value of open quotes', v: money(s.quotedOpen, 0), sub: s.estCount ? `avg ${money(s.avgQuote, 0)} per estimate` : undefined },
      { l: 'Win rate', v: pctStr(s.winRate), sub: `${s.projCount} won of ${s.estCount + s.projCount} jobs` },
      { l: `New in ${month}`, v: String(s.newEst), sub: `${s.startedMonth} started · ${money(s.wonMonth, 0)} won` },
    ] },
    { title: 'What we are achieving', icon: TrendingUp, tiles: [
      { l: 'Projects running', v: String(s.projCount), sub: s.projCount ? `avg ${money(s.avgProject, 0)} contract` : undefined },
      { l: 'Contract value (won)', v: money(s.contract, 0), sub: 'including issued client change orders' },
      { l: 'Expected profit', v: money(s.profit, 0), sub: `${pctStr(s.marginPct)} margin on budget${s.unpriced ? ` · ${s.unpriced} project${s.unpriced > 1 ? 's' : ''} with no contract price left out` : ''}`, tone: s.profit < 0 ? 'bad' : 'ok' },
      { l: 'Earned to date', v: money(s.earned, 0), sub: 'contract × % of budget spent' },
    ] },
    { title: 'What we are spending', icon: Wallet, tiles: [
      { l: 'Project budget (cost)', v: money(s.budget, 0) },
      { l: 'Actual cost to date', v: money(s.actual, 0), sub: `${pctStr(s.spentPct)} of budget` },
      { l: 'Budget left', v: money(s.left, 0), tone: s.left < 0 ? 'bad' : undefined },
      { l: 'Projects over budget', v: String(s.overCount), tone: s.overCount ? 'bad' : 'ok' },
    ] },
  ];
}

function Snapshot({ groups }: { groups: Group[] }) {
  return (
    <div className="grid lg:grid-cols-3 gap-4">
      {groups.map(g => (
        <section key={g.title} className="card p-4 space-y-3" aria-label={g.title}>
          <h2 className="section-title flex items-center gap-2">{g.icon && <g.icon size={16} className="text-muted-foreground" aria-hidden />}{g.title}</h2>
          <div className="stat-grid grid-cols-2">
            {g.tiles.map(t => <MetricCard key={t.l} compact label={t.l} value={t.v} sub={t.sub} tone={t.tone} />)}
          </div>
        </section>))}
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
    <Dialog as="form" onSubmit={go} title={`Rename ${row.started ? 'project' : 'estimate'}`} onClose={onClose}>
        <label className="text-sm font-medium block space-y-1"><span>Name</span><input className="input" autoFocus value={name} onChange={e => setName(e.target.value)} onFocus={e => e.target.select()} /></label>
        {row.ref && <p className="meta">The number {row.ref} stays the same.{row.started ? ' No PIN is needed: only the name changes, not the budget.' : ''}</p>}
        {err && <p className="text-sm text-bad" role="alert">{err}</p>}
        <div className="flex justify-end gap-2"><button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn-primary" disabled={busy || !clean}>{busy ? 'Saving…' : 'Rename'}</button></div>
    </Dialog>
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
    <Dialog tone="danger" title={`Delete ${rows.length === 1 ? 'estimate' : `${rows.length} estimates`}`} onClose={onClose}>
        <ul className="text-sm list-disc pl-5 max-h-48 overflow-y-auto">{rows.map(r => <li key={r.id}>{r.name}{r.ref ? ` · ${r.ref}` : ''}</li>)}</ul>
        <p className="text-sm text-muted-foreground">This removes {rows.length === 1 ? 'it' : 'them'} with all sections and lines. It can&apos;t be undone. Started projects can&apos;t be deleted here.</p>
        {err && <p className="text-sm text-bad" role="alert">{err}</p>}
        <div className="flex justify-end gap-2"><button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn-danger" disabled={busy} onClick={go}>{busy ? 'Deleting…' : 'Delete permanently'}</button></div>
    </Dialog>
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
    <Dialog size="lg" title="New estimate" onClose={onClose}>
        <div className="flex gap-2"><input className="input" aria-label="Search monday leads" placeholder="Search monday leads by name, client or phase" value={q} onChange={e => setQ(e.target.value)} />
          <button className="btn" onClick={sync} disabled={syncing}><RefreshCw size={15} className={syncing ? 'animate-spin' : ''} aria-hidden />{syncing ? 'Refreshing…' : 'Refresh'}</button></div>
        <div className="max-h-48 overflow-y-auto border rounded-md divide-y">
          {list.map(l => <button key={l.id} onClick={() => pick(l)} aria-pressed={lead?.id === l.id} className={`block w-full text-left px-2.5 py-1.5 text-sm hover:bg-hover ${lead?.id === l.id ? 'bg-info-soft' : ''}`}>
            <span className="font-medium">{l.name}</span> <span className="text-muted-foreground">· {l.client} · {l.phase}</span></button>)}
          {!list.length && <div className="p-3 text-sm text-muted-foreground">No leads loaded. Refresh to pull the monday Jobs board, or type the details below.</div>}
        </div>
        <div className="grid sm:grid-cols-2 gap-3">
          <label className="text-sm font-medium space-y-1 block"><span>Job name <span className="text-bad" aria-hidden>*</span></span><input required className="input" value={f.name} onChange={e => setF({ ...f, name: e.target.value })} /></label>
          <label className="text-sm font-medium space-y-1 block"><span>Client</span><input className="input" value={f.client} onChange={e => setF({ ...f, client: e.target.value })} /></label>
          <label className="text-sm font-medium space-y-1 block"><span>Wave estimate #</span><input className="input" value={f.estimate_no} onChange={e => setF({ ...f, estimate_no: e.target.value })} /></label>
          <label className="text-sm font-medium space-y-1 block"><span>Scope</span><select className="input" value={f.scope} onChange={e => setF({ ...f, scope: e.target.value })}>{SCOPES.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}</select></label>
        </div>
        {err && <p className="text-sm text-bad" role="alert">{err}</p>}
        <div className="flex justify-end gap-2"><button className="btn" onClick={onClose}>Cancel</button><button className="btn-primary" onClick={create}>Create estimate</button></div>
    </Dialog>
  );
}
