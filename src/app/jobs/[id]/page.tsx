'use client';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { coLabel, coSummary, money, newId, paidOutside, r2, slug, taxRate } from '@/lib/calc';
import { unitPrice, ROLE_ORDER } from '@/lib/catalog';
import { INSTALL_KINDS, SCOPES, type CatalogItem, type LibItem, type LibraryEntry, type Line, type Section } from '@/lib/types';
import { useApp } from '@/components/AuthGate';
import { useJob, blankLine } from '@/hooks/useJob';
import SectionCard from '@/components/job/SectionCard';
import PricingPanel from '@/components/job/PricingPanel';
import WavePanel from '@/components/job/WavePanel';
import InvoicesPanel from '@/components/job/InvoicesPanel';
import ChangeOrdersPanel from '@/components/job/ChangeOrdersPanel';
import { ProjectRecordPanel, ClientPaymentsPanel, InstallersPanel } from '@/components/job/MoneyPanels';
import { useMoney } from '@/hooks/useMoney';
import CatalogPicker from '@/components/job/CatalogPicker';
import AddSectionMenu from '@/components/job/AddSectionMenu';
import Popover from '@/components/job/Popover';
import Kpi, { type Hue } from '@/components/Kpi';
import { PiggyBank, Receipt, TrendingUp, Wallet, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import TextInput from '@/components/TextInput';
import NumInput from '@/components/NumInput';
import type { JobView } from '@/components/job/types';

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
  const [toast, setToast] = useState<{ msg: string; undo?: () => void } | null>(null);
  const loadLib = () => supabase.from('library').select('*').order('pos').then(({ data }) => setLibrary(data || []));
  useEffect(() => { loadLib(); }, []);

  const mode = viewMode ?? (d?.job.started ? 'project' : 'estimation');
  const taxKey = `taxin:${email}:${mode}`;
  useEffect(() => { try { setTaxIn(localStorage.getItem(taxKey) === '1'); } catch {} }, [taxKey]);
  const flash = (msg: string, undo?: () => void) => { setToast({ msg, undo }); setTimeout(() => setToast(t => (t?.msg === msg ? null : t)), 8000); };

  const openCO = useMemo(() => d?.cos.find(c => !c.issued) || null, [d]);
  if (status.error && !d) return <div className="card text-bad">Couldn&apos;t load this job: {status.error}</div>;
  if (!d || !calc) return <div className="text-muted">Loading…</div>;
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
  /** Lines added to a change order carry their qty × rate as the change order's budget. */
  const coBudget = (qty: number | null | undefined, rate: number | null | undefined) => (started && openCO && (qty != null || rate != null)
    ? { bud_qty: qty ?? null, bud_rate: rate ?? null, budget: qty != null && rate != null ? r2(qty * rate) : null } : {});
  const linesFrom = (sec: Section, items: LibItem[]): Line[] => items.map((it, i) => blankLine({
    job_id: job.id, section_id: sec.id, pos: i + 1, name: it.name, type: it.type || 'Material', role: it.role || null, est_rate: it.rate ?? null, est_qty: it.qty ?? null, unit: it.unit || null,
    ...(started ? { proj_only: !openCO, co_id: openCO?.id || null, act_rate: it.rate ?? null } : {}), ...coBudget(it.qty, it.rate),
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
    const lines = items.map((it, i) => blankLine({ job_id: job.id, section_id: sec.id, pos: i + 1, ...it, ...(started ? { proj_only: !openCO, co_id: openCO?.id || null } : {}), ...coBudget(it.est_qty, it.est_rate) }));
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
    if (exists && !confirm(`Replace the existing"${exists.name}" button?`)) return;
    const row = { id: lid, name, pos: exists?.pos ?? library.length + 1, mk: sec.mk, items, sheet_sqft: sec.sheet_sqft, ctext: sec.ctext, presets: exists?.presets || [], wave_group: sec.wgrp };
    const { error } = await supabase.from('library').upsert(row); if (error) return flash(error.message);
    await loadLib();
    flash(`Saved"${name}" as a section button`, async () => { if (exists) await supabase.from('library').upsert(exists); else await supabase.from('library').delete().eq('id', lid); loadLib(); setToast(null); });
  };

  const libButtons = (sec: Section) => editable && !started ? <>
    {d.lines.some(l => l.section_id === sec.id && l.cat_id) && <button className="btn-sm" onClick={() => setPicker({ kind: 'finish', sec })}>Change finish</button>}
    {canEditLib && <button className="btn-sm" onClick={() => saveAsLibrary(sec)}>Save as a section button</button>}
  </> : null;

  const v: JobView = { d, calc, api, st, editable, mode, tx, openCO, libButtons, foldCmd, onlyLeft, receiptCostIds: money$.receiptCostIds, photos: { files: money$.m.files, thumbs: money$.thumbs, busy: money$.busy, api: money$.api } };
  const ticked = d.lines.filter(l => l.kind === 'todo' && l.done);
  const visibleLib = library.filter(e => !(hideInstall && INSTALL_KINDS.includes(e.id.toLowerCase())));
  const sections = [...d.sections].sort((a, b) => a.pos - b.pos).filter(s => mode === 'project' || (!s.proj_only && !s.co_id));
  const mondayPhase = started ? 'Won' : job.estimate_no ? 'Quotation / Proposal' : 'Estimation';

  const updateMonday = async () => {
    const { data: s } = await supabase.auth.getSession();
    const r = await fetch('/api/monday', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${s.session?.access_token}` }, body: JSON.stringify({ jobId: job.id }) });
    const j = await r.json().catch(() => ({})); flash(r.ok ? `monday updated: ${j.message || 'done'}` : `monday: ${j.error || r.statusText}`);
  };

  const saveState = status.offline ? { t: 'Offline · read-only copy', c: 'text-warn', dot: 'bg-[var(--warn)]' }
    : status.error ? { t: 'Not saved · ' + status.error, c: 'text-bad', dot: 'bg-[var(--bad)]' }
    : status.pending ? { t: 'Saving…', c: 'text-muted', dot: 'bg-[var(--muted)] animate-pulse' } : { t: 'All changes saved', c: 'text-muted', dot: 'bg-[var(--ok)]' };
  const scopeLabel = SCOPES.find(s => s.id === job.scope)?.label || '';
  const budgetNow = started ? calc.budget : calc.pr.P;
  const marginBase = started ? calc.contractTotal : calc.pr.Q;
  // Actual cost: cost entries and line actuals (with the design cost, from useJob), plus what was paid to installers
  // and paid invoices not matched to a cost entry, all before HST. Counted once the job has started.
  const outside = paidOutside(money$.m.instPays, money$.m.invoices);
  const actual = started ? r2(calc.actual + outside.total) : calc.actual;
  const design = started ? Number(job.design_fee || 0) : 0;
  const onLines = r2(calc.actual - design);
  const actualParts = started ? [
    onLines && `${money(tx(onLines), 0)} costs`, outside.installers && `${money(tx(outside.installers), 0)} installers`,
    design && `${money(tx(design), 0)} design`, outside.invoices && `${money(tx(outside.invoices), 0)} paid invoices`,
  ].filter(Boolean) as string[] : [];
  // Labour entered on install sections: if those are the same installer payments, they would count twice.
  const installLabour = r2(d.lines.filter(l => l.kind === 'item' && l.type === 'Labour' && INSTALL_KINDS.includes((d.sections.find(s => s.id === l.section_id)?.lib || '').toLowerCase()))
    .reduce((a, l) => a + (calc.act.get(l.id)?.amount ?? 0), 0));
  const usedPct = budgetNow ? actual / budgetNow * 100 : 0;
  const coName = openCO ? coLabel(d.cos, openCO.id) : '';
  const stage = !started ? { t: 'Estimating', c: 'badge-blue' } : openCO ? { t: `${coName} open`, c: 'badge-violet' } : { t: 'Project', c: 'badge-green' };
  const startedBy = personName(job.started_by);
  const issued = d.cos.filter(c => c.issued);
  const tile = (label: string, val: number, color: string, sub?: ReactNode, bar?: number, icon: LucideIcon = Wallet, hue: Hue = 'blue') => (
    <Kpi key={label} icon={icon} hue={hue} label={label} value={<span className={color}>{money(tx(val))}</span>} sub={sub}>
      {bar !== undefined && <div className="meter mt-2.5"><div className={bar > 100 ? 'bg-bad-bar' : bar >= 90 ? 'bg-warn-bar' : 'bg-info-bar'} style={{ width: `${Math.min(bar, 100)}%` }} /></div>}
    </Kpi>
  );
  const keyDate = (label: string, key: 'contract_signed' | 'start_date' | 'closed_date', hint?: string) => {
    const bad = key === 'closed_date' && job.closed_date && job.start_date && job.closed_date < job.start_date;
    return <label className="field w-44"><span>{label}{hint && <span className="font-normal"> · {hint}</span>}</span>
      <input type="date" className={`input ${bad ? 'border-[var(--bad)]!' : ''}`} title={bad ? 'The closing date is before the start date' : undefined} disabled={!editable} value={job[key] || ''} onChange={e => api.patchJob({ [key]: e.target.value || null })} /></label>;
  };
  const toggleTax = () => { setTaxIn(!taxIn); try { localStorage.setItem(taxKey, !taxIn ? '1' : '0'); } catch {} };

  return (
    <div className="space-y-4">
      <section className="hero hero-job space-y-4">
      <div className="hero-head space-y-1 pt-1">
      <Link href="/" className="hero-back text-sm">← All jobs</Link>

      {/* Title row: what the job is, where it stands, and whether it's saved */}
      <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
        <div className="mr-auto min-w-0">
          <div className="flex items-center gap-2 text-[13px] text-muted">
            <span className="font-semibold text-ink2 tabular-nums">{job.ref}</span><span>·</span><span>{scopeLabel}</span>
          </div>
          <div className="flex flex-wrap items-center gap-3 mt-0.5">
            <JobName name={job.name} editable={editable} started={started} onRename={name => api.patchJob({ name })} />
            <span className={`badge ${stage.c}`}>{stage.t}</span>
          </div>
        </div>
        <div className="flex items-center gap-3 pt-1">
          <span className={`inline-flex items-center gap-1.5 text-[13px] ${saveState.c}`} title={status.savedAt ? `Last saved ${status.savedAt.toLocaleTimeString('en-CA')}` : undefined}>
            <span className={`h-2 w-2 rounded-full ${saveState.dot}`} />{saveState.t}
          </span>
          {editable && <Popover align="right" panelClass="w-52" button={({ toggle }) => <button className="btn px-2!" aria-label="More actions" title="More actions" onClick={toggle}>⋯</button>}>
            {close => <div className="py-1">
              {started && <button className="menu-item" onClick={() => { close(); setModal('reopen'); }}>Reopen the estimate…</button>}
              {job.drive && <a className="menu-item" href={job.drive} target="_blank" rel="noreferrer" onClick={close}>Open the Drive folder ↗</a>}
              {!started && <button className="menu-item text-bad!" onClick={() => { close(); setModal('delete'); }}>Delete this job…</button>}
            </div>}
          </Popover>}
        </div>
      </div>
      </div>

      {/* Job details */}
      <div className="card py-3! grid gap-x-5 gap-y-2 sm:grid-cols-2 lg:grid-cols-[minmax(0,20rem)_minmax(0,12rem)_minmax(0,14rem)_1fr] items-end">
        <label className="field"><span>Client</span><TextInput value={job.client} disabled={!editable} onChange={client => api.patchJob({ client })} /></label>
        <label className="field"><span>Wave estimate #</span><TextInput value={job.estimate_no} disabled={!editable} onChange={estimate_no => api.patchJob({ estimate_no: estimate_no || null })} /></label>
        <label className="field"><span>Scope</span><select className="input" disabled={!editable || started} title={started ? 'Scope is fixed once the project starts' : undefined} value={job.scope} onChange={e => api.patchJob({ scope: e.target.value })}>{SCOPES.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}</select></label>
        {job.drive ? <a className="justify-self-end text-sm text-accent hover:underline pb-1.5" href={job.drive} target="_blank" rel="noreferrer">Drive folder ↗</a> : <span />}
      </div>
      </section>

      {/* Stage: estimate / change order / project, and the actions that go with it */}
      <div className="card py-3! space-y-2">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="seg-group">
            <button onClick={() => setViewMode('estimation')} className={`seg ${mode === 'estimation' ? 'seg-on' : ''}`}>Estimate</button>
            <button disabled={!started || !editable} title={started ? 'Price added or removed scope' : 'Start the project first'} onClick={async () => { if (!openCO) await api.openCO(); setViewMode('project'); }} className={`seg ${mode === 'project' && openCO ? 'seg-on' : ''}`}>Change order</button>
            <button disabled={!started} title={started ? undefined : 'Start the project first'} onClick={() => setViewMode('project')} className={`seg ${mode === 'project' && !openCO ? 'seg-on' : ''}`}>Project</button>
          </div>
          <span className="text-sm text-ink2">{!started ? 'The budget is open while you estimate.' : openCO ? <>New lines go on <b>{coName}</b> until it&apos;s issued.</> : 'The budget is fixed.'}</span>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {started && <label className="flex items-center gap-2 text-sm text-ink2">Contract
              <NumInput className={`w-32 text-right ${!Number(job.contract) ? 'border-[var(--bad)]!' : ''}`} value={job.contract} disabled={!editable} onChange={v => api.patchJob({ contract: v ?? 0 })} />
            </label>}
            <div className="seg-group" title="Show amounts before or after tax">
              <button className={`seg seg-sm ${!taxIn ? 'seg-on' : ''}`} onClick={() => taxIn && toggleTax()}>Before tax</button>
              <button className={`seg seg-sm ${taxIn ? 'seg-on' : ''}`} onClick={() => !taxIn && toggleTax()}>With tax {r2(rate * 100)}%</button>
            </div>
            {editable && !started && <button className="btn-primary bg-[var(--ok)]! hover:brightness-95" onClick={() => setModal('start')}>Start the project…</button>}
            {editable && openCO && <>
              <button className="btn text-bad" onClick={() => confirm(`Discard ${coName} and everything on it?`) && api.deleteCO(openCO.id)}>Discard</button>
              <button className="btn-primary" onClick={() => setModal('issue')}>Issue {coName}…</button>
            </>}
          </div>
        </div>
        {started && <div className="flex flex-wrap items-end gap-x-5 gap-y-2 pt-2 border-t border-line">
          {keyDate('Contract signed', 'contract_signed')}
          {keyDate('Start date', 'start_date', 'actual, on site')}
          {keyDate('Closing date', 'closed_date', 'end of work')}
          <div className="text-[13px] text-muted pb-1.5 min-w-0">
            Started in the app {new Date(job.started!).toLocaleDateString('en-CA', { month: 'short', day: 'numeric', year: 'numeric' })}{startedBy ? ` by ${startedBy}` : ''}
            {!Number(job.contract) && <span className="text-bad"> · contract price not set</span>}
            {issued.length > 0 && ' · ' + issued.map(c => `${coLabel(d.cos, c.id)} ${c.type}${c.type === 'client' ? ' ' + money(Number(c.price)) : ''}`).join(' · ')}
          </div>
        </div>}
      </div>

      {/* Money at a glance */}
      <div className="kpi-grid grid grid-cols-2 xl:grid-cols-4 gap-3">
        {tile(started ? 'Budget · fixed' : 'Budget · estimated', budgetNow, 'text-ink', undefined, undefined, Wallet, 'blue')}
        {tile('Actual cost to date', actual, 'text-ink', <>{budgetNow ? `${usedPct.toFixed(0)}% of the budget used` : ''}{actualParts.length > 1 && <span className="block">{actualParts.join(' · ')}</span>}</>, budgetNow ? usedPct : undefined, Receipt, 'violet')}
        {tile('Budget left', budgetNow - actual, budgetNow - actual < 0 ? 'text-bad' : 'text-ok', actual ? (usedPct > 100 ? 'Over budget' : 'Budget less actual') : 'No costs entered yet', undefined, PiggyBank, 'amber')}
        {tile(started ? 'Margin on contract' : 'Margin on budget', marginBase - budgetNow, marginBase - budgetNow < 0 ? 'text-bad' : 'text-ok', marginBase ? `${((marginBase - budgetNow) / marginBase * 100).toFixed(0)}% margin${started ? ` · ${money(tx(marginBase - actual))} on actual` : ''}` : '', undefined, TrendingUp, 'green')}
      </div>

      {/* Sections toolbar */}
      <div className="flex flex-wrap items-center gap-2 border-y border-line py-2.5">
        {editable && (!started || mode === 'project') && <AddSectionMenu library={visibleLib} target={started ? (openCO ? coName : 'the project, outside the budget') : undefined}
          onAdd={(e, pid) => addFromLibrary(e, pid)} onNewOption={canEditLib ? (e, name) => addNewOption(e, name) : undefined}
          onCatalogue={() => setPicker({ kind: 'add' })} onBlank={addBlank} />}
        {editable && started && mode === 'estimation' && <span className="text-sm text-muted">Switch to Project or Change order to add sections.</span>}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <button className="btn" onClick={() => setFoldCmd(c => ({ n: c.n + 1, fold: !c.fold }))}>{foldCmd.fold ? 'Expand all' : 'Collapse all'}</button>
          <button className={`btn ${onlyLeft ? 'btn-on' : ''}`} aria-pressed={onlyLeft} onClick={() => setOnlyLeft(!onlyLeft)}>{onlyLeft ? '✓ ' : ''}Only what&apos;s left</button>
          <button className="btn" disabled={!editable || !ticked.length} onClick={() => { if (confirm(`Untick all ${ticked.length} ticked items?`)) ticked.forEach(l => api.patchLine(l.id, { done: false })); }}>Clear ticks{ticked.length ? ` (${ticked.length})` : ''}</button>
        </div>
      </div>

      {started && <ChangeOrdersPanel v={v} onNew={async () => { await api.openCO(); setViewMode('project'); }} onIssue={() => setModal('issue')} />}
      {started && <>
        <ProjectRecordPanel job={job} editable={editable} patchJob={api.patchJob} money={money$} />
        <ClientPaymentsPanel job={job} contractTotal={calc.contractTotal} rate={rate} editable={editable} patchJob={api.patchJob} money={money$} />
        <InstallersPanel rate={rate} editable={editable} money={money$} costs={d.costs} receiptCostIds={money$.receiptCostIds} installLabour={installLabour} />
      </>}
      <InvoicesPanel job={job} contractTotal={started ? calc.contractTotal : 0} rate={rate} editable={editable} money={money$} costs={d.costs} lines={d.lines} />
      <PricingPanel v={v} />
      <WavePanel v={v} library={library} />

      <div className="space-y-3">
        {sections.map((s, i) => <SectionCard key={s.id} v={v} sec={s} num={i + 1} />)}
        {!sections.length && <div className="card text-muted text-sm">No sections yet. Use <b>+ Add section</b> above.</div>}
      </div>

      {toast && <div className="toast fixed bottom-4 right-4 flex items-center gap-3 z-50">{toast.msg}{toast.undo && <button className="underline" onClick={toast.undo}>Undo</button>}<button onClick={() => setToast(null)}>×</button></div>}

      {picker && <CatalogPicker title={picker.kind === 'finish' ? 'Pick the new finish (any product, the tier is what counts)' : 'Add from catalogue'}
        onClose={() => setPicker(null)} onPick={(c, tier, all) => picker.kind === 'finish' ? changeFinish(picker.sec, c, tier, all) : addFromCatalog(c, tier, all)} />}
      {modal && <Modal kind={modal} onClose={() => setModal(null)} job={job} quoted={calc.pr.Q} api={api} openCOId={openCO?.id} coName={openCO ? coLabel(d.cos, openCO.id) : ''} coNote={openCO?.note || ''} coSum={openCO ? coSummary(openCO.id, d.sections, d.lines, calc.act, job, st) : undefined} onDeleted={() => router.push('/')} />}
    </div>
  );
}

function JobName({ name, editable, started, onRename }: { name: string; editable: boolean; started: boolean; onRename: (name: string) => void }) {
  const [editing, setEditing] = useState(false); const [t, setT] = useState(name);
  const save = () => { const n = t.trim(); if (n && n !== name) onRename(n); setEditing(false); };
  if (editing) return (
    <form className="flex flex-wrap items-center gap-2" onSubmit={e => { e.preventDefault(); save(); }}>
      <input className="input display text-3xl font-semibold min-w-[20rem] max-w-2xl" aria-label="Job name" autoFocus value={t} onChange={e => setT(e.target.value)} onFocus={e => e.target.select()} onKeyDown={e => { if (e.key === 'Escape') setEditing(false); }} />
      <button type="submit" className="btn-primary" disabled={!t.trim()}>Save</button>
      <button type="button" className="btn" onClick={() => setEditing(false)}>Cancel</button>
    </form>
  );
  return (
    <div className="flex flex-wrap items-center gap-3">
      <h1 className="display text-3xl font-semibold">{name}</h1>
      {editable && <button className="text-[13px] text-accent hover:underline" title={started ? 'Rename this project (no PIN needed: the budget stays locked)' : 'Rename this estimate'} onClick={() => { setT(name); setEditing(true); }}>Rename</button>}
    </div>
  );
}

function Modal({ kind, onClose, job, quoted, api, openCOId, coName, coNote, coSum, onDeleted }: { kind: 'start' | 'reopen' | 'delete' | 'issue'; onClose: () => void; job: { name: string }; quoted: number; api: ReturnType<typeof useJob>['api']; openCOId?: string; coName: string; coNote?: string; coSum?: ReturnType<typeof coSummary>; onDeleted: () => void }) {
  const [pin, setPin] = useState(''); const [contract, setContract] = useState<number | null>(quoted); const [name, setName] = useState('');
  const [coType, setCoType] = useState<'client' | 'internal'>('client'); const [price, setPrice] = useState<number | null>(coSum ? coSum.suggested : null); const [note, setNote] = useState(coNote || '');
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  const go = async (fn: () => Promise<unknown>) => { setBusy(true); setErr(''); try { await fn(); onClose(); } catch (e) { setErr((e as Error).message); } setBusy(false); };
  return (
    <div className="dialog-backdrop fixed inset-0 flex items-center justify-center p-4 z-50" onClick={onClose}>
      <div className="dialog w-full max-w-md p-5 space-y-3" onClick={e => e.stopPropagation()}>
        {kind === 'start' && <>
          <h2 className="text-lg font-semibold">Start project</h2>
          <p className="text-sm text-ink2">This locks the estimate as the budget. Choose a PIN; you&apos;ll need it to reopen the estimate.</p>
          <label className="text-sm block">Contract value<NumInput value={contract} onChange={setContract} /></label>
          <label className="text-sm block">PIN<input className="input" type="password" value={pin} onChange={e => setPin(e.target.value)} /></label>
          <button className="btn-primary w-full" disabled={busy || pin.length < 4} onClick={() => go(() => api.startProject(pin, contract ?? quoted))}>Start project</button>
        </>}
        {kind === 'reopen' && <>
          <h2 className="text-lg font-semibold">Reopen estimate</h2>
          <p className="text-sm text-ink2">Only possible while nothing has been entered on the project yet.</p>
          <label className="text-sm block">PIN<input className="input" type="password" value={pin} onChange={e => setPin(e.target.value)} /></label>
          <button className="btn-primary w-full" disabled={busy || !pin} onClick={() => go(() => api.reopen(pin))}>Reopen</button>
        </>}
        {kind === 'delete' && <>
          <h2 className="text-lg font-semibold text-bad">Delete job</h2>
          <p className="text-sm text-ink2">This deletes the job, its lines and its costs. monday is not touched. Type <b>{job.name}</b> to confirm.</p>
          <input className="input" value={name} onChange={e => setName(e.target.value)} />
          <button className="btn-primary btn-danger w-full" disabled={busy || name !== job.name} onClick={() => go(async () => { await api.deleteJob(); onDeleted(); })}>Delete permanently</button>
        </>}
        {kind === 'issue' && openCOId && <>
          <h2 className="text-lg font-semibold">Issue {coName}</h2>
          <p className="text-sm text-ink2">Once issued it&apos;s locked; corrections go on a new change order.</p>
          <label className="text-sm block">What changed<input className="input" value={note} placeholder="e.g. Add cladding on the rear wall" onChange={e => setNote(e.target.value)} /></label>
          {coSum && <p className="text-sm text-ink2">Cost of the {coSum.lines} line{coSum.lines === 1 ? '' : 's'} on it: <b>{money(coSum.cost)}</b>. Suggested price with the job&apos;s markup: <b>{money(coSum.suggested)}</b> (before tax).</p>}
          <div className="flex gap-4 text-sm">
            <label><input type="radio" checked={coType === 'client'} onChange={() => setCoType('client')} /> Client (adds a price to the contract)</label>
            <label><input type="radio" checked={coType === 'internal'} onChange={() => setCoType('internal')} /> Internal</label>
          </div>
          {coType === 'client' && <label className="text-sm block">Price to client, before tax (negative for a credit)<NumInput value={price} onChange={setPrice} /></label>}
          <button className="btn-primary w-full" disabled={busy || (coType === 'client' && price === null)} onClick={() => go(() => api.patchCO(openCOId, { issued: new Date().toISOString().slice(0, 10), type: coType, price: coType === 'client' ? price || 0 : 0, note: note.trim() || null }))}>Issue</button>
        </>}
        {err && <p className="text-sm text-bad">{err}</p>}
        <button className="btn w-full" onClick={onClose}>Cancel</button>
      </div>
    </div>
  );
}

/** A readable name for whoever started the project:"jeff.h@cladcan.ca" → "Jeff H". Ids from the old hub have no name, so they're left out. */
function personName(v: string | null): string | null {
  if (!v || /^u_[A-Za-z0-9]+$/.test(v)) return null;
  const local = v.includes('@') ? v.split('@')[0] : v;
  return local.split(/[._-]+/).filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1)).join(' ') || null;
}
