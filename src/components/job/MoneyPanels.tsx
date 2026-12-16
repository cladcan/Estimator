'use client';
// The project record (site and client contact; the key dates sit in the job header) and the money in and out of a job: client payments against the agreed
// cash / non-cash split, holdback, installers and what was paid to them.
import { useState } from 'react';
import { cashOfAgreed, cashPartOf, clientBalance, hstForMethod, hstOf, installerAgreed, installerBalance, money, payHst, r2 } from '@/lib/calc';
import { PAY_KINDS, PAY_METHODS, type Cost, type Installer, type InstallerProfile, type Invoice, type Job, type PayMethod, type PayKind, type Payment } from '@/lib/types';
import Link from 'next/link';
import { useInstallerProfiles } from '@/hooks/useInstallerProfiles';
import WsibBadge from '@/components/installers/WsibBadge';
import type { MoneyApi, MoneyData } from '@/hooks/useMoney';
import PaymentPhotos from '@/components/job/PaymentPhotos';
import TextInput from '@/components/TextInput';
import NumInput from '@/components/NumInput';
import CashSplit from '@/components/CashSplit';

type Money = { m: MoneyData; api: MoneyApi; error: string; needsSetup: boolean; thumbs: Record<string, string>; busy: string; invoicesNeedSetup?: boolean };
const photosOf = (mo: Money) => ({ files: mo.m.files, thumbs: mo.thumbs, busy: mo.busy, api: mo.api });
const SETUP = 'Payments and installers are not set up yet: run supabase/add-payments.sql in Supabase.';
const today = () => new Date().toISOString().slice(0, 10);

function Head({ title, open, setOpen, right }: { title: string; open: boolean; setOpen: (o: boolean) => void; right?: React.ReactNode }) {
  return <div className="flex flex-wrap items-center gap-3"><button className="label" onClick={() => setOpen(!open)}><span className="chev" data-open={!!(open)} aria-hidden="true">▸</span> {title}</button>{right}</div>;
}
function Stat({ l, v, sub, tone }: { l: string; v: string; sub?: string; tone?: 'ok' | 'bad' | 'warn' }) {
  const c = tone === 'bad' ? 'text-bad' : tone === 'ok' ? 'text-ok' : tone === 'warn' ? 'text-warn' : '';
  return <div className="tile"><div className="label">{l}</div><div className={`text-xl font-semibold ${c}`}>{v}</div>{sub && <div className="text-xs text-muted">{sub}</div>}</div>;
}
const MethodSelect = ({ value, disabled, onChange }: { value: string; disabled: boolean; onChange: (v: PayMethod) => void }) =>
  <select className="input w-28" disabled={disabled} value={value} onChange={e => onChange(e.target.value as PayMethod)}>{PAY_METHODS.map(x => <option key={x.id} value={x.id}>{x.label}</option>)}</select>;

// ───── Project record ─────
export function ProjectRecordPanel({ job, editable, patchJob, money: mo }: { job: Job; editable: boolean; patchJob: (p: Partial<Job>) => unknown; money?: Money }) {
  const [open, setOpen] = useState(true);
  const status = job.closed_date ? `Closed ${job.closed_date}` : job.start_date || job.started ? 'Running' : '';
  return (
    <div className="card space-y-3">
      <Head title="Project record" open={open} setOpen={setOpen} right={status && <span className={`pill ${job.closed_date ? 'tone-gray' : 'tone-green'}`}>{status}</span>} />
      {mo?.error && <div className="text-sm text-bad">{mo.error}</div>}
      {open && <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <label className="text-sm text-ink2 flex flex-col gap-1 lg:col-span-2">Site address<TextInput value={job.site_address ?? null} disabled={!editable} onChange={v => patchJob({ site_address: v || null })} /></label>
        <label className="text-sm text-ink2 flex flex-col gap-1">Site supervisor<TextInput value={job.site_supervisor ?? null} disabled={!editable} onChange={v => patchJob({ site_supervisor: v || null })} /></label>
        <label className="text-sm text-ink2 flex flex-col gap-1">Designer<span className="flex gap-2">
          <TextInput className="min-w-0 flex-1" value={job.designer ?? null} disabled={!editable} placeholder={job.designer_external ? 'Outside designer or firm' : 'Who designed it'} onChange={v => patchJob({ designer: v || null })} />
          <select className="input w-32" aria-label="In-house or outsourced" disabled={!editable} value={job.designer_external ? 'external' : 'internal'} onChange={e => patchJob({ designer_external: e.target.value === 'external' })}>
            <option value="internal">In-house</option><option value="external">Outsourced</option></select></span></label>
        <label className="text-sm text-ink2 flex flex-col gap-1" title="What the designer is paid. Counted in the job's actual cost once the job has started (the estimate already includes design, so the budget doesn't change)">Design cost paid (before HST)<NumInput value={job.design_fee ?? null} disabled={!editable} placeholder="0.00" onChange={v => patchJob({ design_fee: v })} />
          {mo && !mo.needsSetup && <PaymentPhotos photos={photosOf(mo)} link={{ for_design: true }} amount={Number(job.design_fee) || undefined} editable={editable} title="Add a photo of the cheque or bank draft paid to the designer" />}</label>
        <label className="text-sm text-ink2 flex flex-col gap-1">Invoice #<TextInput value={job.invoice_no ?? null} disabled={!editable} onChange={v => patchJob({ invoice_no: v || null })} /></label>
        <label className="text-sm text-ink2 flex flex-col gap-1">Client phone<TextInput value={job.client_phone ?? null} disabled={!editable} onChange={v => patchJob({ client_phone: v || null })} /></label>
        <label className="text-sm text-ink2 flex flex-col gap-1">Client email<TextInput value={job.client_email ?? null} disabled={!editable} onChange={v => patchJob({ client_email: v || null })} /></label>
        <label className="text-sm text-ink2 flex flex-col gap-1 lg:col-span-2">Notes<TextInput value={job.record_notes ?? null} disabled={!editable} placeholder="Anything to remember about this job" onChange={v => patchJob({ record_notes: v || null })} /></label>
      </div>}
    </div>
  );
}

// ───── Client payments ─────
export function ClientPaymentsPanel({ job, contractTotal, rate, editable, patchJob, money: mo }: { job: Job; contractTotal: number; rate: number; editable: boolean; patchJob: (p: Partial<Job>) => unknown; money: Money }) {
  const [open, setOpen] = useState(true);
  const { m, api } = mo;
  const pays = [...m.payments].sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  const b = clientBalance(contractTotal, cashPartOf(job, contractTotal), rate, job.holdback_pct, pays);
  const hasCash = b.cashTotal > 0;
  /** HST part of a payment: none on cash. */
  const hstFor = (amount: unknown, method: string) => hstForMethod(amount, method, rate);
  const pct = r2(rate * 100);
  const can = editable && !mo.needsSetup;
  // The invoices sent to the client, to say which one each payment pays.
  const sentInv = mo.invoicesNeedSetup ? [] : m.invoices.filter(i => i.direction === 'sent').sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  const invTotal = (i: Invoice) => r2(Number(i.amount || 0) + Number(i.hst || 0));
  const invLeft = (i: Invoice, except?: string) => r2(invTotal(i) - pays.filter(p => p.invoice_id === i.id && p.id !== except).reduce((a, p) => a + Number(p.amount || 0), 0));
  const invLabel = (i: Invoice) => `#${i.number || '?'} · ${i.date || ''} · ${money(invTotal(i))}${i.status === 'cancelled' ? ' (cancelled)' : ''}`;
  const pickInvoice = (p: Payment, invoice_id: string | null) => {
    const inv = sentInv.find(i => i.id === invoice_id);
    // An empty payment takes what is left on the invoice.
    const amount = inv && !Number(p.amount) ? Math.max(0, invLeft(inv, p.id)) : undefined;
    api.patchPayment(p.id, amount !== undefined ? { invoice_id, amount, hst: hstFor(amount, p.method) } : { invoice_id });
  };
  return (
    <div className="card space-y-3">
      <Head title={`Client payments (${pays.length})`} open={open} setOpen={setOpen} right={<>
        <span className="text-sm text-ink2">{money(b.received)} received of {money(b.total)}</span>
        {can && <button className="btn ml-auto" onClick={() => api.addPayment({ method: hasCash && b.cashLeft > 0 && b.otherLeft <= 0 ? 'cash' : 'etransfer', kind: pays.length ? 'progress' : 'deposit' })}>+ Payment received</button>}
      </>} />
      {mo.needsSetup && <div className="text-sm text-warn">{SETUP}</div>}
      {mo.error && <div className="text-sm text-bad">{mo.error}</div>}
      {mo.busy && <div className="text-sm text-ink2">{mo.busy}</div>}
      {open && <>
        <div className="flex flex-wrap items-end gap-4 text-sm text-ink2">
          <div className="flex flex-col gap-1">Agreed with the client
            <CashSplit all={job.cash_all} cash={job.cash_agreed} disabled={!editable} cashLabel="Cash part, before HST" onChange={p => patchJob({ cash_all: p.all, cash_agreed: p.cash })} /></div>
          <div className="pb-1">{job.cash_all
            ? <>Price {money(contractTotal)}, all in cash: <b>{money(b.cashTotal)}</b> (no HST)</>
            : hasCash
              ? <>Price {money(contractTotal)}: cash part <b>{money(b.cashTotal)}</b> (no HST) + {money(r2(contractTotal - b.cashTotal))} + {pct}% HST <b>{money(b.otherTotal)}</b> = <b>{money(r2(b.cashTotal + b.otherTotal))}</b></>
              : <>Price {money(contractTotal)} + {pct}% HST = <b>{money(b.otherTotal)}</b></>}
            {Math.abs(b.total - (b.cashTotal + b.otherTotal)) > 0.005 && <> · with the cash actually paid, the job comes to <b>{money(b.total)}</b></>}</div>
          <label className="flex items-center gap-2 pb-1"><input type="checkbox" disabled={!editable} checked={job.holdback_pct != null} onChange={e => patchJob({ holdback_pct: e.target.checked ? 10 : null })} />Client keeps a holdback</label>
          {job.holdback_pct != null && <label className="flex items-center gap-1 pb-1"><NumInput className="w-16" value={job.holdback_pct} disabled={!editable} onChange={v => patchJob({ holdback_pct: v ?? 0 })} />%</label>}
        </div>
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
          <Stat l="Received" v={money(b.received)} sub={`${money(b.receivedCash)} cash (no HST) · ${money(b.receivedOther)} other`} />
          <Stat l="Still owing" v={money(b.owing)} tone={b.owing > 0.005 ? 'warn' : b.owing < -0.005 ? 'bad' : 'ok'} sub={b.owing < -0.005 ? 'more received than the price: check the payments' : b.holdbackHeld > 0 ? `${money(b.dueNow)} due now · ${money(b.holdbackHeld)} holdback` : undefined} />
          {hasCash
            ? <Stat l="Left by method" v={`${money(Math.max(0, b.cashLeft))} cash`} sub={b.cashLeft < -0.005 ? `${money(b.otherLeft)} cheque / e-transfer / card · ${money(-b.cashLeft)} more cash than agreed` : `${money(b.otherLeft)} cheque / e-transfer / card`} />
            : <Stat l="Holdback" v={money(b.holdbackHeld)} sub={job.holdback_pct != null ? `${job.holdback_pct}% of ${money(b.total)} · ${money(b.holdbackReleased)} released` : 'no holdback on this job'} />}
          <Stat l="HST collected" v={money(b.hstCollected)} sub={`of ${money(b.hstTotal)} HST on the job · none on cash`} />
        </div>
        {pays.length > 0 ? <div className="overflow-x-auto"><table className="w-full text-sm">
          <thead><tr className="text-left text-muted"><th className="py-1 pr-2">Date</th><th className="pr-2">Received (incl. HST)</th><th className="pr-2">HST part</th><th className="pr-2">Method</th><th className="pr-2">For</th>{sentInv.length > 0 && <th className="pr-2">Pays invoice</th>}<th className="pr-2">Cheque / ref / receipt #</th><th className="pr-2">Note</th><th className="pr-2">Cheque / draft photos</th><th /></tr></thead>
          <tbody>{pays.map(p => (
            <tr key={p.id} className={`border-t border-line ${p.method === 'cash' ? 'bg-warn-soft/50' : ''}`}>
              <td className="py-1 pr-2"><input type="date" className="input w-36" disabled={!can} value={p.date || ''} onChange={e => api.patchPayment(p.id, { date: e.target.value || today() })} /></td>
              <td className="pr-2"><NumInput className="w-32" value={p.amount} disabled={!can} onChange={v => api.patchPayment(p.id, { amount: v ?? 0, hst: hstFor(v, p.method) })} /></td>
              <td className="pr-2 text-right text-ink2">{money(payHst(p))}</td>
              <td className="pr-2"><MethodSelect value={p.method} disabled={!can} onChange={method => api.patchPayment(p.id, { method, hst: hstFor(p.amount, method) })} /></td>
              <td className="pr-2"><select className="input w-36" disabled={!can} value={p.kind} onChange={e => api.patchPayment(p.id, { kind: e.target.value as PayKind })}>{PAY_KINDS.map(k => <option key={k.id} value={k.id}>{k.label}</option>)}</select></td>
              {sentInv.length > 0 && <td className="pr-2"><select className={`input w-56 ${!p.invoice_id ? 'text-muted' : ''}`} disabled={!can} value={p.invoice_id || ''} onChange={e => pickInvoice(p, e.target.value || null)}>
                <option value="">No invoice</option>{sentInv.map(i => <option key={i.id} value={i.id}>{invLabel(i)}</option>)}</select></td>}
              <td className="pr-2"><TextInput className="w-32" value={p.ref} disabled={!can} onChange={v => api.patchPayment(p.id, { ref: v || null })} /></td>
              <td className="pr-2"><TextInput className="w-40" value={p.note} disabled={!can} onChange={v => api.patchPayment(p.id, { note: v || null })} /></td>
              <td className="pr-2"><PaymentPhotos photos={photosOf(mo)} link={{ payment_id: p.id }} amount={Number(p.amount)} editable={can} /></td>
              <td className="text-right">{can && <button className="text-bad" title="Delete payment" onClick={() => confirm(`Delete the ${money(Number(p.amount))} payment of ${p.date}?`) && api.deletePayment(p.id)}>×</button>}</td>
            </tr>))}</tbody>
        </table></div> : !mo.needsSetup && <div className="text-sm text-muted">No payments yet. Add each amount received, with its date and how it was paid. Past payments can be added with their real date.</div>}
        <div className="text-xs text-muted">Type what was received, HST included. The HST part is worked out at this job&apos;s {pct}% rate. Cash carries no HST: a cash payment counts in full against the price. Record each payment, with a photo of the cheque, bank draft or receipt where there is one, and the invoice it pays: the invoice is marked paid once its payments cover it. On a phone, + Photo opens the camera.</div>
      </>}
    </div>
  );
}

// ───── Installers ─────
export function InstallersPanel({ rate, editable, money: mo, costs, receiptCostIds, installLabour = 0 }: { rate: number; editable: boolean; money: Money; costs: Cost[]; receiptCostIds: Set<string>; installLabour?: number }) {
  const [open, setOpen] = useState(true);
  const { m, api } = mo;
  const can = editable && !mo.needsSetup;
  const dir = useInstallerProfiles();
  const profileOf = (i: Installer) => (i.profile_id ? dir.list.find(p => p.id === i.profile_id) : undefined);
  /** What a job's installer takes from the directory: who they are, their HST # and WSIB. */
  const fromProfile = (p: InstallerProfile): Partial<Installer> => ({ profile_id: p.id, name: p.name, company: p.company, phone: p.phone, email: p.email, hst_no: p.hst_no, wsib: [p.wsib_no, p.wsib_expiry && `expires ${p.wsib_expiry}`].filter(Boolean).join(' · ') || null });
  const onJob = new Set(m.installers.map(i => i.profile_id).filter(Boolean));
  const pickable = dir.list.filter(p => p.active && !onJob.has(p.id)).sort((a, b) => a.name.localeCompare(b.name));
  const addFrom = (id: string) => {
    if (id === '__new') {
      const name = prompt('New installer name'); if (!name?.trim()) return;
      dir.api.add({ name: name.trim() }).then(p => api.addInstaller(fromProfile(p)));
      return;
    }
    const p = dir.list.find(x => x.id === id); if (p) api.addInstaller(fromProfile(p));
  };
  const perIns = m.installers.map(i => installerBalance(installerAgreed(i, rate), m.instPays.filter(p => p.installer_id === i.id), rate));
  const totals = { paid: r2(perIns.reduce((a, x) => a + x.paid, 0)), paidCash: r2(perIns.reduce((a, x) => a + x.paidCash, 0)), left: r2(perIns.reduce((a, x) => a + Math.max(0, x.left), 0)) };
  const pct = r2(rate * 100);
  const cashCosts = costs.filter(c => c.method === 'cash');
  const cashCostTotal = r2(cashCosts.reduce((a, c) => a + Number(c.amount || 0) + Number(c.tax || 0), 0));
  const noReceipt = cashCosts.filter(c => !receiptCostIds.has(c.id)).length;
  const instCashNoReceipt = m.instPays.filter(p => p.method === 'cash' && !m.files.some(f => f.installer_payment_id === p.id)).length;
  return (
    <div className="card space-y-3">
      <Head title={`Installers (${m.installers.length})`} open={open} setOpen={setOpen} right={<>
        {m.installers.length > 0 && <span className="text-sm text-ink2">{money(totals.paid)} paid · {money(totals.left)} left to pay</span>}
        {can && (dir.needsSetup
          ? <button className="btn ml-auto" onClick={() => api.addInstaller()}>+ Installer</button>
          : <select className="input w-56 ml-auto" aria-label="Add an installer from the list" value="" onChange={e => addFrom(e.target.value)}>
              <option value="">+ Installer from the list…</option>
              {pickable.map(p => <option key={p.id} value={p.id}>{p.name || '(no name)'}{p.company ? ` · ${p.company}` : ''}{p.expertise ? ` · ${p.expertise}` : ''}</option>)}
              <option value="__new">+ New installer (adds to the list)…</option>
            </select>)}
      </>} />
      {mo.needsSetup && <div className="text-sm text-warn">{SETUP}</div>}
      {!mo.needsSetup && dir.needsSetup && <div className="text-sm text-warn">Run supabase/add-installer-directory.sql in Supabase to pick installers from the <Link className="underline" href="/installers">Installers</Link> list.</div>}
      {mo.error && <div className="text-sm text-bad">{mo.error}</div>}
      {dir.error && <div className="text-sm text-bad">{dir.error}</div>}
      {mo.busy && <div className="text-sm text-ink2">{mo.busy}</div>}
      {open && <>
        {m.installers.map(ins => {
          const prof = profileOf(ins);
          const pays = m.instPays.filter(p => p.installer_id === ins.id).sort((a, b) => (a.date || '').localeCompare(b.date || ''));
          const ag = installerAgreed(ins, rate);
          const b = installerBalance(ag, pays, rate);
          const hstFor = (v: number | null, method: string, hstNo = ins.hst_no) => (hstNo && hstNo.trim() && method !== 'cash' ? hstOf(v, rate) : 0);
          /** Entering or clearing the HST # changes the HST part of the payments already made. */
          const setHstNo = (v: string) => {
            api.patchInstaller(ins.id, { hst_no: v || null });
            if (!!(v && v.trim()) !== ag.charges) for (const p of pays) api.patchInstPay(p.id, { hst: hstFor(p.amount, p.method, v) });
          };
          const field = (label: string, key: 'name' | 'company' | 'phone' | 'email' | 'hst_no' | 'wsib' | 'basis' | 'note', w = '', ph?: string) => (
            <label className={`text-xs text-muted [&_input]:text-ink flex flex-col gap-0.5 ${w}`}>{label}<TextInput value={ins[key]} placeholder={ph} disabled={!can} onChange={v => {
              if (key === 'hst_no') setHstNo(v); else api.patchInstaller(ins.id, { [key]: key === 'name' ? v : v || null });
              // Who they are is kept in the directory: a change here is saved there too.
              if (prof && (key === 'name' || key === 'company' || key === 'phone' || key === 'email' || key === 'hst_no')) dir.api.patch(prof.id, { [key]: key === 'name' ? v : v || null });
            }} /></label>
          );
          return (
            <div key={ins.id} className="rounded-lg border border-line p-3 space-y-2">
              <div className="grid sm:grid-cols-2 lg:grid-cols-6 gap-2 items-end">
                {prof || dir.needsSetup ? field('Installer', 'name', 'lg:col-span-2', 'Name')
                  : <label className="text-xs text-muted flex flex-col gap-0.5 lg:col-span-2">Installer
                    <span className="flex gap-1"><TextInput className="min-w-0 flex-1" value={ins.name} placeholder="Name" disabled={!can} onChange={v => api.patchInstaller(ins.id, { name: v })} />
                      {can && <select className="input w-32" aria-label="Pick from the installer list" value="" onChange={e => { const p = dir.list.find(x => x.id === e.target.value); if (p) api.patchInstaller(ins.id, fromProfile(p)); }}>
                        <option value="">From list…</option>{dir.list.filter(p => p.active).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}</span></label>}
                {field('Company', 'company')}
                {field('Phone', 'phone')}
                {field('Email', 'email')}
                {field('HST #', 'hst_no', '', 'if they charge HST')}
                <label className="text-xs text-muted [&_input]:text-ink flex flex-col gap-0.5" title="The whole amount agreed with them. Leave 'includes HST' unticked when it was agreed before tax: the HST is added for you.">{ag.charges && !ins.agreed_tax_in && !ins.cash_all ? 'Agreed amount (before HST)' : 'Agreed amount'}<NumInput value={ins.agreed} disabled={!can} onChange={v => api.patchInstaller(ins.id, ins.agreed_cash_pct != null ? { agreed: v, agreed_cash: cashOfAgreed(v, null, ins.agreed_cash_pct) } : { agreed: v })} /></label>
                <div className="text-xs text-muted flex flex-col gap-0.5 lg:col-span-2">How it is paid
                  <span className="flex flex-wrap items-center gap-2"><CashSplit compact withPct all={ins.cash_all} cash={ins.agreed_cash} pct={ins.agreed_cash_pct} base={ins.agreed} disabled={!can} cashLabel="Cash" onChange={p => api.patchInstaller(ins.id, { cash_all: p.all, agreed_cash: p.cash, agreed_cash_pct: p.pct ?? null })} />
                    {!ins.cash_all && <label className="flex items-center gap-1" title={ag.charges ? 'Tick when the agreed amount already has the HST in it' : 'No HST # entered, so no HST is added'}><input type="checkbox" disabled={!can || !ag.charges} checked={ag.charges && ins.agreed_tax_in} onChange={e => api.patchInstaller(ins.id, { agreed_tax_in: e.target.checked })} />includes HST</label>}</span></div>
                {field('How it was agreed', 'basis', '', 'e.g. $3.25/SF, lump sum')}
                <label className="text-xs text-muted [&_input]:text-ink flex flex-col gap-0.5">Started<input type="date" className="input" disabled={!can} value={ins.start_date || ''} onChange={e => api.patchInstaller(ins.id, { start_date: e.target.value || null })} /></label>
                <label className="text-xs text-muted [&_input]:text-ink flex flex-col gap-0.5">Finished<input type="date" className="input" disabled={!can} value={ins.end_date || ''} onChange={e => api.patchInstaller(ins.id, { end_date: e.target.value || null })} /></label>
                {prof
                  ? <div className="text-xs text-muted flex flex-col gap-0.5">WSIB clearance
                      <span className="flex flex-wrap items-center gap-1 text-ink">{prof.wsib_no && <span>{prof.wsib_no}</span>}<WsibBadge expiry={prof.wsib_expiry} hasCert={!!prof.wsib_path} />
                        {prof.wsib_path && <button className="text-accent underline" onClick={() => dir.api.viewCert(prof)}>certificate</button>}</span></div>
                  : field('WSIB clearance', 'wsib', '', 'certificate # / expiry')}
                {field('Note', 'note', 'lg:col-span-2')}
                {can && <div className="text-right lg:col-span-4 flex flex-wrap justify-end gap-2">
                  {prof && <button className="btn-sm" title="Copy the latest name, contact, HST # and WSIB from the Installers list" onClick={() => { const p = fromProfile(prof); api.patchInstaller(ins.id, p); if (!!(p.hst_no && p.hst_no.trim()) !== ag.charges) for (const x of pays) api.patchInstPay(x.id, { hst: hstFor(x.amount, x.method, p.hst_no) }); }}>Refresh from list</button>}
                  {prof && <Link className="btn-sm" href="/installers">Open in Installers</Link>}
                  <button className="btn-sm text-bad" onClick={() => confirm(`Remove ${ins.name || 'this installer'} and the payments to them?`) && api.deleteInstaller(ins.id)}>Remove installer</button></div>}
              </div>
              <div className="flex flex-wrap gap-4 text-sm">
                {ins.cash_all
                  ? <span>Agreed <b>{money(ag.owed)}</b>, all in cash (no HST)</span>
                  : !ag.charges
                  ? <span>Agreed <b>{money(ag.owed)}</b>{ag.cash > 0 && <> ({money(ag.cash)} cash)</>} <span className="text-muted">· no HST: they have no HST # entered. Enter it if they charge HST.</span></span>
                  : ag.cash > 0
                    ? <span>Agreed {money(ag.typed)}{ins.agreed_cash_pct != null && <> ({ins.agreed_cash_pct}% cash)</>}: {money(ag.cash)} cash (no HST) + {money(r2(ag.pre - ag.cash))} + {money(ag.hst)} HST ({pct}%) = <b>{money(ag.owed)}</b> to pay</span>
                    : ins.agreed_tax_in
                      ? <span>Agreed <b>{money(ag.owed)}</b> incl. HST <span className="text-muted">({money(ag.pre)} + {money(ag.hst)} HST)</span></span>
                      : <span>Agreed {money(ag.pre)} + {money(ag.hst)} HST ({pct}%) = <b>{money(ag.owed)}</b> to pay</span>}
                <span>Paid <b>{money(b.paid)}</b>{b.paidCash > 0 ? ` (${money(b.paidCash)} cash)` : ''}</span>
                <span className={b.left < -0.005 ? 'text-bad' : b.left < 0.005 && b.paid > 0 ? 'text-ok' : ''}>Left to pay <b>{money(b.left)}</b>{b.left < -0.005 ? ' · paid more than agreed' : b.left < 0.005 && b.paid > 0 ? ' · paid in full' : b.cashLeft > 0.005 ? ` (${money(b.cashLeft)} cash · ${money(b.otherLeft)} other)` : ''}</span>
                {b.hst > 0 && <span className="text-muted">HST paid {money(b.hst)}</span>}
              </div>
              {pays.length > 0 && <table className="w-full text-sm max-w-5xl"><thead><tr className="text-left text-muted text-xs"><th className="pr-2">Date</th><th className="pr-2">Paid</th><th className="pr-2">HST part</th><th className="pr-2">Method</th><th className="pr-2">Cheque / ref / invoice #</th><th className="pr-2">Note</th><th className="pr-2">Cheque / draft photos</th><th /></tr></thead>
                <tbody>{pays.map(p => (
                  <tr key={p.id} className={`border-t border-line ${p.method === 'cash' ? 'bg-warn-soft/50' : ''}`}>
                    <td className="py-1 pr-2"><input type="date" className="input w-36" disabled={!can} value={p.date || ''} onChange={e => api.patchInstPay(p.id, { date: e.target.value || today() })} /></td>
                    <td className="pr-2"><NumInput className="w-28" value={p.amount} disabled={!can} onChange={v => api.patchInstPay(p.id, { amount: v ?? 0, hst: hstFor(v, p.method) })} /></td>
                    <td className="pr-2 text-right text-ink2">{money(payHst(p))}</td>
                    <td className="pr-2"><MethodSelect value={p.method} disabled={!can} onChange={method => api.patchInstPay(p.id, { method, hst: hstFor(p.amount, method) })} /></td>
                    <td className="pr-2"><TextInput className="w-32" value={p.ref} disabled={!can} onChange={v => api.patchInstPay(p.id, { ref: v || null })} /></td>
                    <td className="pr-2"><TextInput className="w-40" value={p.note} disabled={!can} onChange={v => api.patchInstPay(p.id, { note: v || null })} /></td>
                    <td className="pr-2"><PaymentPhotos photos={photosOf(mo)} link={{ installer_payment_id: p.id }} amount={Number(p.amount)} editable={can} /></td>
                    <td className="text-right">{can && <button className="text-bad" title="Delete payment" onClick={() => confirm(`Delete the ${money(Number(p.amount))} payment of ${p.date}?`) && api.deleteInstPay(p.id)}>×</button>}</td>
                  </tr>))}</tbody></table>}
              {can && <button className="btn-sm" onClick={() => api.addInstPay(ins.id)}>+ Payment to {ins.name || 'installer'}</button>}
            </div>
          );
        })}
        {!m.installers.length && !mo.needsSetup && <div className="text-sm text-muted">No installers yet. Add who installed this job, what was agreed with them, and each payment made to them.</div>}
        {(cashCosts.length > 0 || totals.paidCash > 0) && <div className="text-sm text-ink2">
          Cash paid out on this job: <b>{money(r2(totals.paidCash + cashCostTotal))}</b> ({money(totals.paidCash)} to installers, {money(cashCostTotal)} in costs marked cash)
          {noReceipt + instCashNoReceipt > 0 && <span className="text-warn"> · {noReceipt + instCashNoReceipt} cash payment{noReceipt + instCashNoReceipt > 1 ? 's' : ''} with no receipt on file</span>}
        </div>}
        {installLabour > 0 && <div className="text-sm text-ink2">The install lines already have {money(installLabour)} of labour entered, so that is the installation cost. Payments here are tracked only and do not add to the actual cost.</div>}
        <div className="text-xs text-muted">This tracks what is paid to installers. The payments count in the job&apos;s actual cost (before HST) only when no install labour is entered on the install lines; otherwise that labour is the cost. Pick installers from the Installers list (their HST # and WSIB come with them). Type the whole agreed amount and pick how it is paid: all with HST, all cash, or part cash (type the cash part in dollars, or switch to % to type a percentage of the agreed amount, e.g. 30%). Tick &ldquo;includes HST&rdquo; only when the agreed number already has the HST in it, otherwise {pct}% HST is added to the part not in cash. HST applies only when the installer has an HST #, and never to cash: a cash payment counts in full against the agreed amount. Type payments as paid, HST included.</div>
      </>}
    </div>
  );
}
