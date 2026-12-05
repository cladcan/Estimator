'use client';
import { useEffect, useMemo, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { coLabel, money, newId, r2, slug, taxRate } from '@/lib/calc';
import { unitPrice, ROLE_ORDER } from '@/lib/catalog';
import { INSTALL_KINDS, SCOPES, type CatalogItem, type LibItem, type LibraryEntry, type Line, type Section } from '@/lib/types';
import { useApp } from '@/components/AuthGate';
import { useJob, blankLine } from '@/hooks/useJob';
import SectionCard from '@/components/job/SectionCard';
import PricingPanel from '@/components/job/PricingPanel';
import WavePanel from '@/components/job/WavePanel';
import InvoicesPanel from '@/components/job/InvoicesPanel';
import { ProjectRecordPanel, ClientPaymentsPanel, InstallersPanel } from '@/components/job/MoneyPanels';
import { useMoney } from '@/hooks/useMoney';
import CatalogPicker from '@/components/job/CatalogPicker';
import LibraryMenu from '@/components/job/LibraryMenu';
import Link from 'next/link';
import { Banknote, Calculator, ClipboardList, Paperclip, AlertTriangle, ArrowLeft, Check, ChevronsDownUp, ChevronsUpDown, CloudOff, ExternalLink, ListChecks, Loader2, Pencil, Play, RotateCcw, Trash2, X } from 'lucide-react';
import { Dialog, MetricCard, ProgressBar, StatusBadge, type Tone } from '@/components/ui';
import TextInput from '@/components/TextInput';
import NumInput from '@/components/NumInput';
import type { JobView } from '@/components/job/types';

type JobTab = 'work' | 'money' | 'record' | 'files';
const TABS: JobTab[] = ['work', 'money', 'record', 'files'];

const blankSection = (p: Partial<Section> & Pick<Section, 'job_id' | 'name'>): Section => ({
  id: newId('s'), pos: 0, lib: null, preset: null, area: null, sheet_sqft: null, mk: null, fmk: null, fmkm: 'amt', fin: false, ctext: null, wgrp: null, tier: null,
  proj_only: false, proj_off: false, co_id: null, act_override: null, ...p,
});

export default function JobPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { settings: st, can, email } = useApp();
  const canEdit = can('jobs', 'edit'), canEditLib = can('library', 'edit');
  const { d, calc, status, api } = useJob(id, st);
  const money$ = useMoney(id);
  const [library, setLibrary] = useState<LibraryEntry[]>([]);
  const [viewMode, setViewMode] = useState<'estimation' | 'project' | null>(null);
  const [taxIn, setTaxIn] = useState(false);
  const [picker, setPicker] = useState<null | { kind: 'add' } | { kind: 'finish'; sec: Section }>(null);
  const [modal, setModal] = useState<null | 'start' | 'reopen' | 'delete' | 'issue'>(null);
  const [foldCmd, setFoldCmd] = useState({ n: 0, fold: false });
  const [onlyLeft, setOnlyLeft] = useState(false);
  const [tab, setTabState] = useState<JobTab>('work');
  // The tab is kept in the address (#payments) so a link or a refresh opens the same tab.
  useEffect(() => { const h = window.location.hash.slice(1) as JobTab; if (TABS.includes(h)) setTabState(h); }, []);
  const setTab = (t: JobTab) => { setTabState(t); window.history.replaceState(null, '', t === 'work' ? window.location.pathname : `#${t}`); };
  const [toast, setToast] = useState<{ msg: string; undo?: () => void } | null>(null);
  const loadLib = () => supabase.from('library').select('*').order('pos').then(({ data }) => setLibrary(data || []));
  useEffect(() => { loadLib(); }, []);

  const mode = viewMode ?? (d?.job.started ? 'project' : 'estimation');
  const taxKey = `taxin:${email}:${mode}`;
  useEffect(() => { try { setTaxIn(localStorage.getItem(taxKey) === '1'); } catch {} }, [taxKey]);
  const flash = (msg: string, undo?: () => void) => { setToast({ msg, undo }); setTimeout(() => setToast(t => (t?.msg === msg ? null : t)), 8000); };

  const openCO = useMemo(() => d?.cos.find(c => !c.issued) || null, [d]);
  if (status.error && !d) return <div className="card text-bad" role="alert">Couldn&apos;t load this job: {status.error}</div>;
  if (!d || !calc) return <div className="text-muted-foreground text-sm" role="status">Loading…</div>;
  const { job } = d;
  const started = !!job.started;
  const editable = canEdit && !status.offline;
  const rate = taxRate(job, st);
  const tx = (val: number) => (taxIn ? val * (1 + rate) : val);
  const hideInstall = ['supply', 'design', 'design_supply'].includes(job.scope);

  // ───── add sections ─────
  const placeAfterSameKind = (lib: string | null, newIds: string[]) => {
    const ids = d.sections.map(s => s.id);
    const lastSame = [...d.sections].reverse().find(s => lib && s.lib === lib);
    const at = lastSame ? ids.indexOf(lastSame.id) + 1 : ids.length;
    ids.splice(at, 0, ...newIds); return ids;
  };
  const sectionFlags = () => (started ? { proj_only: !openCO, co_id: openCO?.id || null } : {});
  const linesFrom = (sec: Section, items: LibItem[]): Line[] => items.map((it, i) => blankLine({
    job_id: job.id, section_id: sec.id, pos: i + 1, name: it.name, type: it.type || 'Material', role: it.role || null, est_rate: it.rate ?? null, est_qty: it.qty ?? null, unit: it.unit || null,
    ...(started ? { proj_only: !openCO, co_id: openCO?.id || null, act_rate: it.rate ?? null } : {}),
  }));
  const addFromLibrary = async (e: LibraryEntry, presetId?: string) => {
    const preset = e.presets?.find(p => p.id === presetId);
    const same = d.sections.filter(s => s.lib === e.id).length;
    const sec = blankSection({ job_id: job.id, name: same ? `${preset?.name || e.name} ${same + 1}` : preset?.name || e.name, lib: e.id, preset: preset?.id || null,
      sheet_sqft: preset?.sheetSqft ?? e.sheet_sqft, ctext: preset?.ctext ?? e.ctext, mk: e.mk, ...sectionFlags() });
    await api.insertSections([sec], linesFrom(sec, preset?.items || e.items || []), placeAfterSameKind(e.id, [sec.id]));
  };
  const addNewOption = async (e: LibraryEntry, name: string) => {
    const preset = { id: newId('pre'), name: `${e.name} - ${name}`, items: e.items || [], sheetSqft: e.sheet_sqft, ctext: e.ctext };
    const presets = [...(e.presets || []), preset];
    const { error } = await supabase.from('library').update({ presets }).eq('id', e.id);
    if (error) return flash(error.message);
    setLibrary(l => l.map(x => (x.id === e.id ? { ...x, presets } : x)));
    await addFromLibrary({ ...e, presets }, preset.id);
  };
  const addBlank = async () => {
    const sec = blankSection({ job_id: job.id, name: 'New section', ...sectionFlags() });
    await api.insertSections([sec], [], placeAfterSameKind(null, [sec.id]));
  };
  const addFromCatalog = async (c: CatalogItem, tier: string, all: CatalogItem[]) => {
    setPicker(null);
    const t = c.tiers.find(x => x.tier === tier)!;
    const lib = (c.category || '').toLowerCase().replace(/[^a-z]+/g, '_') || null;
    const sec = blankSection({ job_id: job.id, name: `${c.name} (${tier})`, lib, tier, fin: st.finished_face_kinds.includes(lib || ''), ...sectionFlags() });
    const items: Partial<Line>[] = [{ name: c.name, type: 'Material', est_rate: unitPrice(c, t), unit: c.use_unit || c.sell_unit, cat_id: c.id, tier, rate_note: t.source || null }];
    const acc = (c.accessories || []).filter(a => !['tool', 'fee'].includes((a.role || '').toLowerCase()))
      .sort((a, b) => (ROLE_ORDER.indexOf(a.role || '') + 99) % 99 - (ROLE_ORDER.indexOf(b.role || '') + 99) % 99);
    for (const a of acc) {
      const ref = a.catId ? all.find(x => x.id === a.catId) : null;
      const refTier = ref?.tiers.find(x => x.tier === tier) || ref?.tiers[0];
      items.push({ name: ref?.name || a.name || 'Accessory', type: a.type || ((a.role || '').toLowerCase() === 'delivery' ? 'Delivery' : 'Material'),
        est_rate: ref && refTier ? unitPrice(ref, refTier) : a.rate ?? null, unit: ref?.use_unit || a.unit || null, cat_id: ref?.id || null, tier: refTier?.tier || null });
    }
    const hasDelivery = acc.some(a => (a.role || '').toLowerCase() === 'delivery');
    if (!hasDelivery) {
      const sameSupplier = c.supplier ? d.lines.find(l => l.cat_id && l.cat_id !== c.id && all.find(x => x.id === l.cat_id)?.supplier === c.supplier) : null;
      items.push(sameSupplier ? { name: `Delivery · with ${sameSupplier.name}`, type: 'Delivery', unit: 'lot', est_qty: 1, est_rate: 0 } : { name: 'Shipping / Delivery', type: 'Delivery', unit: 'lot', est_qty: 1 });
    }
    const lines = items.map((it, i) => blankLine({ job_id: job.id, section_id: sec.id, pos: i + 1, ...it, ...(started ? { proj_only: !openCO, co_id: openCO?.id || null } : {}) }));
    await api.insertSections([sec], lines, placeAfterSameKind(lib, [sec.id]));
  };
  const changeFinish = async (sec: Section, c: CatalogItem, tier: string, all: CatalogItem[]) => {
    setPicker(null);
    for (const l of d.lines.filter(x => x.section_id === sec.id && x.cat_id)) {
      const item = all.find(x => x.id === l.cat_id); const t = item?.tiers.find(x => x.tier === tier); if (!item || !t) continue;
      await api.patchLine(l.id, { est_rate: unitPrice(item, t), tier, rate_note: t.source || null });
    }
    await api.patchSection(sec.id, { tier, name: `${sec.name.replace(/\s*\([^)]*\)\s*$/, '')} (${tier})` });
  };
  const saveAsLibrary = async (sec: Section) => {
    const name = prompt('Name for the new section button', sec.name.replace(/\s+\d+$/, '')); if (!name) return;
    const lid = slug(name) || newId('lib');
    const items: LibItem[] = d.lines.filter(l => l.section_id === sec.id && l.kind === 'item' && !l.phase_id).sort((a, b) => a.pos - b.pos)
      .map(l => ({ name: l.name, type: l.type, role: l.role, rate: l.est_rate, unit: l.unit }));
    const exists = library.find(e => e.id === lid);
    if (exists && !confirm(`Replace the existing "${exists.name}" button?`)) return;
    const row = { id: lid, name, pos: exists?.pos ?? library.length + 1, mk: sec.mk, items, sheet_sqft: sec.sheet_sqft, ctext: sec.ctext, presets: exists?.presets || [], wave_group: sec.wgrp };
    const { error } = await supabase.from('library').upsert(row); if (error) return flash(error.message);
    await loadLib();
    flash(`Saved "${name}" as a section button`, async () => { if (exists) await supabase.from('library').upsert(exists); else await supabase.from('library').delete().eq('id', lid); loadLib(); setToast(null); });
  };

  const libButtons = (sec: Section) => editable && !started ? <>
    {d.lines.some(l => l.section_id === sec.id && l.cat_id) && <button className="btn-sm" onClick={() => setPicker({ kind: 'finish', sec })}>Change finish</button>}
    {canEditLib && <button className="btn-sm" onClick={() => saveAsLibrary(sec)}>Save as a section button</button>}
  </> : null;

  const v: JobView = { d, calc, api, st, editable, mode, tx, openCO, libButtons, foldCmd, onlyLeft, receiptCostIds: money$.receiptCostIds };
  const ticked = d.lines.filter(l => l.kind === 'todo' && l.done);
  const visibleLib = library.filter(e => !(hideInstall && INSTALL_KINDS.includes(e.id.toLowerCase())));
  const sections = [...d.sections].sort((a, b) => a.pos - b.pos).filter(s => mode === 'project' || (!s.proj_only && !s.co_id));
  const tabs: { id: JobTab; label: string; icon: typeof Calculator; count?: number }[] = [
    { id: 'work', label: started ? 'Costs and sections' : 'Estimate', icon: Calculator, count: sections.length },
    ...(started ? [{ id: 'money' as const, label: 'Payments and installers', icon: Banknote, count: money$.m.payments.length + money$.m.installers.length },
      { id: 'record' as const, label: 'Project record', icon: ClipboardList }] : []),
    { id: 'files', label: 'Invoices and receipts', icon: Paperclip },
  ];
  const curTab: JobTab = !started && (tab === 'money' || tab === 'record') ? 'work' : tab;
  const mondayPhase = started ? 'Won' : job.estimate_no ? 'Quotation / Proposal' : 'Estimation';

  const updateMonday = async () => {
    const { data: s } = await supabase.auth.getSession();
    const r = await fetch('/api/monday', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${s.session?.access_token}` }, body: JSON.stringify({ jobId: job.id }) });
    const j = await r.json().catch(() => ({})); flash(r.ok ? `monday updated: ${j.message || 'done'}` : `monday: ${j.error || r.statusText}`);
  };

  const saveState: { t: string; tone: Tone; Icon: typeof Check } = status.offline ? { t: 'Not connected · read-only copy', tone: 'warn', Icon: CloudOff }
    : status.error ? { t: 'Not saved · ' + status.error, tone: 'bad', Icon: AlertTriangle }
    : status.pending ? { t: 'Saving…', tone: 'neutral', Icon: Loader2 } : { t: 'Saved', tone: 'ok', Icon: Check };
  const scopeLabel = SCOPES.find(s => s.id === job.scope)?.label || '';
  const usedPct = calc.budget ? calc.actual / calc.budget * 100 : 0;
  const budgetNow = started ? calc.budget : calc.pr.P;
  const marginBase = started ? calc.contractTotal : calc.pr.Q;
  const stage = !started ? { s: 'estimate' as const, l: 'Estimate' } : openCO ? { s: 'change_order' as const, l: `${coLabel(d.cos, openCO.id)} open` } : { s: 'project' as const, l: 'Project' };
  const diff = budgetNow - calc.actual;

  return (
    <div className="space-y-4">
      {/* Sticky job bar: where you are, the stage, whether it saved, and the key numbers. */}
      <div className="sticky top-12 lg:top-0 z-30 -mx-3 sm:-mx-5 lg:-mx-6 -mt-4 lg:-mt-5 px-3 sm:px-5 lg:px-6 py-2 bg-background/90 backdrop-blur border-b print:static">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 min-w-0">
            <Link href="/" className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1"><ArrowLeft size={14} aria-hidden />Jobs</Link>
            <span className="text-muted-foreground" aria-hidden>/</span>
            <span className="font-medium truncate max-w-[14rem] sm:max-w-xs" aria-current="page">{job.name}</span>
          </nav>
          <StatusBadge status={stage.s}>{stage.l}</StatusBadge>
          <span className={`pill pill-${saveState.tone}`} role="status" aria-live="polite" title={saveState.t}><saveState.Icon size={12} className={status.pending && !status.offline && !status.error ? 'animate-spin' : ''} aria-hidden /><span className="truncate max-w-[16rem]">{saveState.t}</span></span>
          <div className="ml-auto hidden md:flex items-center gap-4 text-xs text-muted-foreground num">
            <span>Budget <b className="text-foreground font-semibold">{money(tx(budgetNow), 0)}</b></span>
            <span>Actual <b className="text-foreground font-semibold">{money(tx(calc.actual), 0)}</b></span>
            <span>Left <b className={`font-semibold ${diff < 0 ? 'text-bad' : 'text-ok'}`}>{money(tx(diff), 0)}</b></span>
          </div>
        </div>
      </div>

      {/* Header */}
      <div className="space-y-2">
        <div className="label">{scopeLabel} · {started ? 'cost tracker' : 'estimate'}</div>
        <JobName name={job.name} editable={editable} started={started} onRename={name => api.patchJob({ name })} />
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          <span className="px-2 py-0.5 bg-muted rounded font-mono text-xs font-medium text-secondary-foreground">{job.ref}</span>
          <label className="flex items-center gap-2 text-muted-foreground">Client<TextInput className="w-44 text-foreground" value={job.client} disabled={!editable} onChange={client => api.patchJob({ client })} /></label>
          <label className="flex items-center gap-2 text-muted-foreground">Wave estimate #<TextInput className="w-28 text-foreground" value={job.estimate_no} disabled={!editable} onChange={estimate_no => api.patchJob({ estimate_no: estimate_no || null })} /></label>
          <label className="flex items-center gap-2 text-muted-foreground">Scope<select className="input w-auto text-foreground" disabled={!editable || started} value={job.scope} onChange={e => api.patchJob({ scope: e.target.value })}>{SCOPES.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}</select></label>
          {job.drive && <a className="text-link hover:underline inline-flex items-center gap-1" href={job.drive} target="_blank" rel="noreferrer">Drive<ExternalLink size={13} aria-hidden /><span className="sr-only">(opens in a new tab)</span></a>}
          {editable && !started && <button className="btn-ghost text-bad ml-auto" onClick={() => setModal('delete')}><Trash2 size={15} aria-hidden />Delete job…</button>}
        </div>
      </div>

      {/* Stage switch + key numbers */}
      <div className="grid lg:grid-cols-[minmax(16rem,auto)_1fr] gap-4 items-start">
        <div className="card space-y-3">
          <div className="inline-flex rounded-full bg-muted p-1" role="tablist" aria-label="Stage">
            <button role="tab" aria-selected={mode === 'estimation'} onClick={() => setViewMode('estimation')} className={`seg ${mode === 'estimation' ? 'seg-on' : ''}`}>Estimation</button>
            <button role="tab" aria-selected={mode === 'project' && !!openCO} disabled={!started || !editable} title={started ? 'Price added or removed scope' : 'Start the project first'} onClick={async () => { if (!openCO) await api.openCO(); setViewMode('project'); }} className={`seg ${mode === 'project' && openCO ? 'seg-on' : ''}`}>Change order</button>
            <button role="tab" aria-selected={mode === 'project' && !openCO} disabled={!started} onClick={() => setViewMode('project')} className={`seg ${mode === 'project' && !openCO ? 'seg-on' : ''}`}>Project</button>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm text-secondary-foreground">
            <span className="mr-auto">{!started ? 'Estimating · budget is open' : openCO ? `${coLabel(d.cos, openCO.id)} open · new lines go on it` : 'Project · budget is fixed'}</span>
            <button className="btn-sm" aria-pressed={taxIn} title="Show amounts with or without tax" onClick={() => { setTaxIn(!taxIn); try { localStorage.setItem(taxKey, !taxIn ? '1' : '0'); } catch {} }}>{taxIn ? `Tax in (${r2(rate * 100)}%)` : 'Before tax'}</button>
          </div>
          {started && <label className="flex items-center gap-2 text-sm text-secondary-foreground">Contract price<NumInput className="w-36" value={job.contract} disabled={!editable} onChange={v => api.patchJob({ contract: v ?? 0 })} />{!Number(job.contract) && <span className="pill pill-bad">not set</span>}</label>}
          <div className="flex flex-wrap gap-2">
            {editable && !started && <button className="btn-primary" onClick={() => setModal('start')}><Play size={15} aria-hidden />Start the project…</button>}
            {editable && started && <button className="btn" onClick={() => setModal('reopen')}><RotateCcw size={15} aria-hidden />Reopen estimate…</button>}
            {editable && openCO && <>
              <button className="btn-primary" onClick={() => setModal('issue')}>Issue {coLabel(d.cos, openCO.id)}…</button>
              <button className="btn-ghost text-bad" onClick={() => confirm('Discard this open change order and everything on it?') && api.deleteCO(openCO.id)}>Discard</button>
            </>}
          </div>
          {started && <div className="meta">Started {new Date(job.started!).toLocaleDateString('en-CA')} by {job.started_by}{d.cos.some(c => c.issued) ? ' · ' + d.cos.filter(c => c.issued).map(c => `${coLabel(d.cos, c.id)} ${c.type}${c.type === 'client' ? ' ' + money(Number(c.price)) : ''}`).join(' · ') : ''}</div>}
        </div>
        <div className="stat-grid grid-cols-2 xl:grid-cols-4 rounded-xl shadow-[var(--shadow-card)]">
          <MetricCard flat label={started ? 'Budget · fixed' : 'Budget (estimated)'} value={money(tx(budgetNow))} tone="primary" sub={started ? 'locked when the project started' : 'open until the project starts'} />
          <MetricCard flat label="Actual cost to date" value={money(tx(calc.actual))} sub={budgetNow ? `${(calc.actual / budgetNow * 100).toFixed(0)}% of the budget used` : ''}>
            {budgetNow > 0 && <div className="mt-2"><ProgressBar pct={calc.actual / budgetNow * 100} size="sm" /></div>}
          </MetricCard>
          <MetricCard flat label="Budget left" value={money(tx(diff))} tone={diff < 0 ? 'bad' : 'ok'} sub={calc.actual ? (usedPct > 100 ? 'over budget' : 'budget less actual') : 'no costs entered yet'} />
          <MetricCard flat label={started ? 'Contract margin' : 'Margin on budget'} value={money(tx(marginBase - budgetNow))} tone={marginBase - budgetNow < 0 ? 'bad' : 'ok'} sub={marginBase ? `${((marginBase - budgetNow) / marginBase * 100).toFixed(0)}% margin${started ? ` · on actual ${money(tx(marginBase - calc.actual))}` : ''}` : ''} />
        </div>
      </div>

      {/* Tabs: the work itself, then money, the record and files. */}
      <div className="border-b flex gap-1 overflow-x-auto -mb-1" role="tablist" aria-label="Job sections">
        {tabs.map(t => (
          <button key={t.id} role="tab" aria-selected={curTab === t.id} aria-controls={`tab-${t.id}`} onClick={() => setTab(t.id)}
            className={`relative inline-flex items-center gap-2 px-3 py-2.5 text-sm font-medium whitespace-nowrap transition-colors ${curTab === t.id ? 'text-foreground' : 'text-muted-foreground hover:text-foreground'}`}>
            <t.icon size={15} aria-hidden />{t.label}{t.count !== undefined && <span className="pill pill-neutral px-1.5 py-0 text-[11px]">{t.count}</span>}
            {curTab === t.id && <span className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-primary" aria-hidden />}
          </button>))}
      </div>

      {curTab === 'work' && <div id="tab-work" role="tabpanel" className="space-y-4">
      {/* Add a section */}
      {editable && (!started || mode === 'project') && (
        <div className="rounded-lg border border-dashed bg-muted/60 p-4 space-y-2">
          <div className="label">Add a section to this job{started ? (openCO ? ` · goes on ${coLabel(d.cos, openCO.id)}` : ' · not in budget') : ''}</div>
          <div className="flex flex-wrap gap-2">
            {visibleLib.map(e => <LibraryMenu key={e.id} e={e} onAdd={pid => addFromLibrary(e, pid)} onNewOption={canEditLib ? name => addNewOption(e, name) : undefined} />)}
            <button className="chip" onClick={() => setPicker({ kind: 'add' })}>+ From catalogue</button>
            <button className="chip border-dashed! text-secondary-foreground!" onClick={addBlank}>+ Blank section</button>
            <Link className="chip border-dashed! text-muted-foreground!" href="/library">Arrange / remove</Link>
          </div>
          <div className="text-xs text-muted-foreground">Click one to open its options, then pick the one to add to the job. &quot;Standard&quot; adds the section with its usual items. Type a new option at the bottom of a menu to keep it for next time.</div>
        </div>
      )}

      <PricingPanel v={v} />
      <WavePanel v={v} library={library} />

      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2 pt-2">
          <h2 className="section-title mr-auto">Sections <span className="text-muted-foreground font-normal">({sections.length})</span></h2>
          <button className="btn-sm" onClick={() => setFoldCmd(c => ({ n: c.n + 1, fold: !c.fold }))}>{foldCmd.fold ? <ChevronsUpDown size={14} aria-hidden /> : <ChevronsDownUp size={14} aria-hidden />}{foldCmd.fold ? 'Open all' : 'Close all'}</button>
          <button className="btn-sm" aria-pressed={onlyLeft} onClick={() => setOnlyLeft(!onlyLeft)}><ListChecks size={14} aria-hidden />{onlyLeft ? 'Show everything' : "Only what's left"}</button>
          <button className="btn-sm" disabled={!editable || !ticked.length} onClick={() => { if (confirm(`Untick all ${ticked.length} ticked items?`)) ticked.forEach(l => api.patchLine(l.id, { done: false })); }}>Clear all ticks</button>
        </div>
        {sections.map((s, i) => <SectionCard key={s.id} v={v} sec={s} num={i + 1} />)}
        {!sections.length && <div className="card text-muted-foreground text-sm text-center py-8">No sections yet. Add one from the buttons above.</div>}
      </div>

      </div>}
      {curTab === 'money' && started && <div id="tab-money" role="tabpanel" className="space-y-4">
        <ClientPaymentsPanel job={job} contractTotal={calc.contractTotal} rate={rate} editable={editable} patchJob={api.patchJob} money={money$} />
        <InstallersPanel rate={rate} editable={editable} money={money$} costs={d.costs} receiptCostIds={money$.receiptCostIds} />
      </div>}
      {curTab === 'record' && started && <div id="tab-record" role="tabpanel"><ProjectRecordPanel job={job} editable={editable} patchJob={api.patchJob} /></div>}
      {curTab === 'files' && <div id="tab-files" role="tabpanel"><InvoicesPanel jobId={job.id} costs={d.costs} lines={d.lines} editable={editable} /></div>}

      {toast && <div role="status" aria-live="polite" className="fixed bottom-3 right-3 left-3 sm:left-auto max-w-md text-sm bg-foreground text-background rounded-lg px-3 py-2 shadow-lg flex items-center gap-3 z-50"><span className="mr-auto">{toast.msg}</span>{toast.undo && <button className="font-semibold underline" onClick={toast.undo}>Undo</button>}<button aria-label="Dismiss" className="opacity-70 hover:opacity-100" onClick={() => setToast(null)}><X size={15} /></button></div>}

      {picker && <CatalogPicker title={picker.kind === 'finish' ? 'Pick the new finish (any product, the tier is what counts)' : 'Add from catalogue'}
        onClose={() => setPicker(null)} onPick={(c, tier, all) => picker.kind === 'finish' ? changeFinish(picker.sec, c, tier, all) : addFromCatalog(c, tier, all)} />}
      {modal && <Modal kind={modal} onClose={() => setModal(null)} job={job} quoted={calc.pr.Q} api={api} openCOId={openCO?.id} coName={openCO ? coLabel(d.cos, openCO.id) : ''} onDeleted={() => router.push('/')} />}
    </div>
  );
}

function JobName({ name, editable, started, onRename }: { name: string; editable: boolean; started: boolean; onRename: (name: string) => void }) {
  const [editing, setEditing] = useState(false); const [t, setT] = useState(name);
  const save = () => { const n = t.trim(); if (n && n !== name) onRename(n); setEditing(false); };
  if (editing) return (
    <form className="flex flex-wrap items-center gap-2" onSubmit={e => { e.preventDefault(); save(); }}>
      <input className="input text-2xl font-semibold min-w-[20rem] max-w-2xl" aria-label="Job name" autoFocus value={t} onChange={e => setT(e.target.value)} onFocus={e => e.target.select()} onKeyDown={e => { if (e.key === 'Escape') setEditing(false); }} />
      <button type="submit" className="btn-primary" disabled={!t.trim()}>Save</button>
      <button type="button" className="btn" onClick={() => setEditing(false)}>Cancel</button>
    </form>
  );
  return (
    <div className="flex flex-wrap items-center gap-3">
      <h1 className="page-title text-[1.75rem]">{name}</h1>
      {editable && <button className="btn-icon" aria-label="Rename" title={started ? 'Rename this project (no PIN needed: the budget stays locked)' : 'Rename this estimate'} onClick={() => { setT(name); setEditing(true); }}><Pencil size={15} /></button>}
    </div>
  );
}

function Modal({ kind, onClose, job, quoted, api, openCOId, coName, onDeleted }: { kind: 'start' | 'reopen' | 'delete' | 'issue'; onClose: () => void; job: { name: string }; quoted: number; api: ReturnType<typeof useJob>['api']; openCOId?: string; coName: string; onDeleted: () => void }) {
  const [pin, setPin] = useState(''); const [contract, setContract] = useState<number | null>(quoted); const [name, setName] = useState('');
  const [coType, setCoType] = useState<'client' | 'internal'>('client'); const [price, setPrice] = useState<number | null>(null);
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const go = async (fn: () => Promise<unknown>) => { setBusy(true); setErr(''); try { await fn(); onClose(); } catch (e) { setErr((e as Error).message); } setBusy(false); };
  return (
    <Dialog title={{ start: 'Start project', reopen: 'Reopen estimate', delete: 'Delete job', issue: `Issue ${coName}` }[kind]} tone={kind === 'delete' ? 'danger' : undefined} onClose={onClose}>
        {kind === 'start' && <>
          <p className="text-sm text-muted-foreground">This locks the estimate as the budget. Choose a PIN; you&apos;ll need it to reopen the estimate.</p>
          <label className="text-sm font-medium block space-y-1">Contract value<NumInput value={contract} onChange={setContract} /></label>
          <label className="text-sm font-medium block space-y-1">PIN<input className="input" type="password" inputMode="numeric" autoComplete="off" value={pin} onChange={e => setPin(e.target.value)} /></label>
          <button className="btn-primary w-full" disabled={busy || pin.length < 4} onClick={() => go(() => api.startProject(pin, contract ?? quoted))}>Start project</button>
        </>}
        {kind === 'reopen' && <>
          <p className="text-sm text-muted-foreground">Only possible while nothing has been entered on the project yet.</p>
          <label className="text-sm font-medium block space-y-1">PIN<input className="input" type="password" inputMode="numeric" autoComplete="off" value={pin} onChange={e => setPin(e.target.value)} /></label>
          <button className="btn-primary w-full" disabled={busy || !pin} onClick={() => go(() => api.reopen(pin))}>Reopen</button>
        </>}
        {kind === 'delete' && <>
          <p className="text-sm text-muted-foreground">This deletes the job, its lines and its costs. monday is not touched. Type <b>{job.name}</b> to confirm.</p>
          <input className="input" value={name} onChange={e => setName(e.target.value)} />
          <button className="btn-danger w-full" disabled={busy || name !== job.name} onClick={() => go(async () => { await api.deleteJob(); onDeleted(); })}>Delete permanently</button>
        </>}
        {kind === 'issue' && openCOId && <>
          <p className="text-sm text-muted-foreground">Once issued it&apos;s locked; corrections go on a new change order.</p>
          <div className="flex gap-4 text-sm">
            <label><input type="radio" checked={coType === 'client'} onChange={() => setCoType('client')} /> Client (adds a price to the contract)</label>
            <label><input type="radio" checked={coType === 'internal'} onChange={() => setCoType('internal')} /> Internal</label>
          </div>
          {coType === 'client' && <label className="text-sm font-medium block space-y-1">Price to client<NumInput value={price} onChange={setPrice} /></label>}
          <button className="btn-primary w-full" disabled={busy || (coType === 'client' && price === null)} onClick={() => go(() => api.patchCO(openCOId, { issued: new Date().toISOString().slice(0, 10), type: coType, price: coType === 'client' ? price || 0 : 0 }))}>Issue</button>
        </>}
        {err && <p className="text-sm text-bad" role="alert">{err}</p>}
        <button className="btn w-full" onClick={onClose}>Cancel</button>
    </Dialog>
  );
}
