'use client';
// Every invoice of a job: the ones sent to the client and the ones received from suppliers, installers,
// designers, subtrades or anyone else. Each keeps its number, date, amount before HST, HST, status and
// photos or PDFs. A received invoice can be matched to the cost entry or design cost it is already counted in.
// One that is marked paid and not matched counts in the actual cost by itself (before HST), so every payment
// for the job is counted, and none twice.
import { useMemo, useState } from 'react';
import CashSplit from '@/components/CashSplit';
import { cashPartOf, clientBalance, countsFromInvoice, hstForMethod, money, r2 } from '@/lib/calc';
import { INVOICE_KINDS, INVOICE_STATUSES, PAY_METHODS, type Cost, type Invoice, type InvoiceDir, type InvoiceKind, type InvoiceStatus, type Job, type Line } from '@/lib/types';
import type { useMoney } from '@/hooks/useMoney';
import PaymentPhotos from '@/components/job/PaymentPhotos';
import TextInput from '@/components/TextInput';
import NumInput from '@/components/NumInput';

type Money = ReturnType<typeof useMoney>;
const SETUP = 'The invoice register is not set up yet: run supabase/add-invoice-register.sql in Supabase.';
const total = (i: Invoice) => r2(Number(i.amount || 0) + Number(i.hst || 0));
const live = (i: Invoice) => i.status !== 'cancelled';
const sum = (l: Invoice[], f: (i: Invoice) => number = total) => r2(l.reduce((a, i) => a + f(i), 0));
const label = (l: { id: string; label: string }[], id: string) => l.find(x => x.id === id)?.label || id;
const today = () => new Date().toISOString().slice(0, 10);
const STATUS_TONE: Record<InvoiceStatus, string> = { unpaid: 'text-warn', partial: 'text-warn', paid: 'text-ok', cancelled: 'text-muted line-through' };

function Stat({ l, v, sub, tone }: { l: string; v: string; sub?: string; tone?: 'ok' | 'bad' | 'warn' }) {
  const c = tone === 'bad' ? 'text-bad' : tone === 'ok' ? 'text-ok' : tone === 'warn' ? 'text-warn' : '';
  return <div className="tile"><div className="label">{l}</div><div className={`text-xl font-semibold ${c}`}>{v}</div>{sub && <div className="text-xs text-muted">{sub}</div>}</div>;
}

export default function InvoicesPanel({ job, contractTotal, rate, editable, money: mo, costs, lines }: {
  job: Job; contractTotal: number; rate: number; editable: boolean; money: Money; costs: Cost[]; lines: Line[];
}) {
  const [open, setOpen] = useState(true);
  const [tab, setTab] = useState<InvoiceDir>('sent');
  const { m, api } = mo;
  const setup = mo.invoicesNeedSetup;
  const can = editable && !setup;
  const photos = { files: m.files, thumbs: mo.thumbs, busy: mo.busy, api };

  const byDate = (a: Invoice, b: Invoice) => (a.date || '').localeCompare(b.date || '') || (a.created_at || '').localeCompare(b.created_at || '');
  const sent = m.invoices.filter(i => i.direction === 'sent').sort(byDate);
  const received = m.invoices.filter(i => i.direction === 'received').sort(byDate);
  const rows = tab === 'sent' ? sent : received;

  // Sent: what the client has been invoiced against the price and what they have paid.
  const b = clientBalance(contractTotal, cashPartOf(job, contractTotal), rate, job.holdback_pct, m.payments);
  const invoiced = sum(sent.filter(live));
  const unpaidSent = sum(sent.filter(i => i.status === 'unpaid' || i.status === 'partial'));
  // Received: what has come in, what is still to pay, and what is not yet in the actual cost.
  const recLive = received.filter(live);
  const unpaidRec = recLive.filter(i => i.status === 'unpaid' || i.status === 'partial');
  const direct = recLive.filter(countsFromInvoice);
  const notInCost = recLive.filter(i => !i.cost_id && !i.for_design && !i.installer_id && i.status !== 'paid');

  const lineName = useMemo(() => new Map(lines.map(l => [l.id, l.name])), [lines]);
  const sortedCosts = useMemo(() => [...costs].sort((a, b) => (b.date || '').localeCompare(a.date || '')), [costs]);
  const costLabel = (c: Cost) => `${c.date || ''} · ${c.name || lineName.get(c.line_id) || 'Cost'} · ${money(Number(c.amount) || 0)}`;
  const parties = [...new Set([...received.map(i => i.party), ...costs.map(c => c.name)].filter(Boolean) as string[])].sort();

  /** HST on an invoice: none on the part paid in cash (all of it when all cash), none from an installer with no HST #. */
  const hstFor = (inv: Invoice, amount: number | null, split: { all?: boolean | null; cash?: number | null } = { all: inv.cash_all, cash: inv.cash_part }) => {
    if (inv.kind === 'installer' && inv.installer_id) { const ins = m.installers.find(x => x.id === inv.installer_id); if (ins && !ins.hst_no) return 0; }
    if (split.all) return 0;
    const taxed = Math.max(0, Number(amount || 0) - Math.max(0, Number(split.cash || 0)));
    return r2(taxed * rate);
  };
  const setStatus = (i: Invoice, status: InvoiceStatus) => api.patchInvoice(i.id, { status, paid_date: status === 'paid' ? i.paid_date || today() : status === 'unpaid' ? null : i.paid_date });
  const setKind = (i: Invoice, kind: InvoiceKind) => api.patchInvoice(i.id, { kind, installer_id: kind === 'installer' ? i.installer_id : null, for_design: kind === 'designer' ? i.for_design : false });
  const setCounted = (i: Invoice, v: string) => api.patchInvoice(i.id, v === 'design' ? { for_design: true, cost_id: null } : { for_design: false, cost_id: v || null });

  // Client payments, by the sent invoice they pay.
  const paysOf = (id: string) => m.payments.filter(p => p.invoice_id === id).sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  const gotOn = (id: string) => r2(paysOf(id).reduce((a, p) => a + Number(p.amount || 0), 0));
  const unlinked = m.payments.filter(p => !p.invoice_id || !sent.some(i => i.id === p.invoice_id));
  const fmtDay = (d: string | null) => { if (!d) return ''; const [y, mo2, day] = d.split('-').map(Number); return new Date(y, mo2 - 1, day).toLocaleDateString('en-CA', { month: 'short', day: 'numeric' }); };
  const addPaymentFor = (i: Invoice) => {
    const left = Math.max(0, r2(total(i) - gotOn(i.id)));
    api.addPayment({ invoice_id: i.id, amount: left, hst: hstForMethod(left, 'etransfer', rate), method: 'etransfer', kind: m.payments.length ? 'progress' : 'deposit', ref: i.number ? `Inv #${i.number}` : null });
  };

  const legacyNo = job.invoice_no && !sent.some(i => (i.number || '').trim() === job.invoice_no!.trim()) ? job.invoice_no : null;
  const add = () => tab === 'sent'
    ? api.addInvoice({ direction: 'sent', kind: 'client', party: job.client || null })
    : api.addInvoice({ direction: 'received', kind: 'supplier' });

  const head = <tr className="text-left text-muted">
    <th className="py-1 pr-2">Date</th>
    {tab === 'received' && <th className="pr-2">From</th>}
    <th className="pr-2">Invoice #</th><th className="pr-2">Before HST</th>{tab === 'received' && <th className="pr-2" title="Paid with HST, in cash (no HST), or part cash">Paid how</th>}<th className="pr-2">HST</th><th className="pr-2 text-right">Total</th>
    {tab === 'sent' && <th className="pr-2" title="Client payments that pay this invoice, with how each was paid and its cheque or receipt photos">Payments received</th>}
    {tab === 'sent' && <th className="pr-2">Due</th>}
    <th className="pr-2">Status</th><th className="pr-2">Paid on</th>
    {tab === 'received' && <th className="pr-2" title="Where this invoice is already counted in the job's actual cost">Counted in cost as</th>}
    <th className="pr-2">Photos / PDF</th><th className="pr-2">Note</th><th />
  </tr>;

  return (
    <div className="card space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <button className="label" onClick={() => setOpen(!open)}><span className="chev" data-open={!!open} aria-hidden="true">▸</span> Invoices ({m.invoices.length})</button>
        <div className="seg-group">
          <button className={`seg seg-sm ${tab === 'sent' ? 'seg-on' : ''}`} onClick={() => { setTab('sent'); setOpen(true); }}>Sent to client ({sent.length})</button>
          <button className={`seg seg-sm ${tab === 'received' ? 'seg-on' : ''}`} onClick={() => { setTab('received'); setOpen(true); }}>Received ({received.length})</button>
        </div>
        {can && <button className="btn ml-auto" onClick={add}>{tab === 'sent' ? '+ Invoice sent' : '+ Invoice received'}</button>}
      </div>
      {setup && <div className="text-sm text-warn">{SETUP}</div>}
      {mo.error && <div className="text-sm text-bad">{mo.error}</div>}
      {mo.busy && <div className="text-sm text-ink2">{mo.busy}</div>}
      {open && !setup && <>
        {tab === 'sent' ? <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
          <Stat l="Invoiced to client" v={money(invoiced)} sub={b.total ? `of ${money(b.total)} price with HST` : 'HST included'} />
          <Stat l="Left to invoice" v={money(r2(b.total - invoiced))} tone={b.total - invoiced < -0.005 ? 'bad' : undefined} sub={b.total - invoiced < -0.005 ? 'more invoiced than the price: check change orders' : undefined} />
          <Stat l="Received from client" v={money(b.received)} sub="from Client payments" />
          <Stat l="Invoiced, not yet paid" v={money(r2(Math.max(0, invoiced - b.received)))} tone={invoiced - b.received > 0.005 ? 'warn' : 'ok'} sub={unpaidSent ? `${money(unpaidSent)} on invoices marked unpaid` : undefined} />
        </div> : <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
          <Stat l="Invoices received" v={money(sum(recLive))} sub={`${money(sum(recLive, i => Number(i.amount || 0)))} before HST · ${money(sum(recLive, i => Number(i.hst || 0)))} HST`} />
          <Stat l="Still to pay" v={money(sum(unpaidRec))} tone={unpaidRec.length ? 'warn' : 'ok'} sub={`${unpaidRec.length} unpaid or partly paid`} />
          <Stat l="Counted from invoices" v={money(sum(direct, i => Number(i.amount || 0)))} sub={`${direct.length} paid, not matched to a cost entry: in the actual cost, before HST`} />
          <Stat l="Not in cost yet" v={`${notInCost.length}`} tone={notInCost.length ? 'warn' : 'ok'} sub={notInCost.length ? `${money(sum(notInCost, i => Number(i.amount || 0)))} before HST: counts once marked paid` : `${money(sum(recLive.filter(i => i.status === 'paid'), i => Number(i.hst || 0)))} HST paid on invoices`} />
        </div>}

        {tab === 'sent' && sent.length > 0 && unlinked.length > 0 && <div className="text-sm text-ink2">{unlinked.length} client payment{unlinked.length > 1 ? 's' : ''} ({money(r2(unlinked.reduce((a, p) => a + Number(p.amount || 0), 0)))}) {unlinked.length > 1 ? 'are' : 'is'} not linked to an invoice yet. Pick the invoice under &ldquo;Pays invoice&rdquo; in Client payments.</div>}
        {tab === 'sent' && legacyNo && can && <div className="text-sm text-ink2">The project record has invoice #{legacyNo}. <button className="text-accent underline" onClick={() => api.addInvoice({ direction: 'sent', kind: 'client', party: job.client || null, number: legacyNo, date: job.closed_date || today() })}>Add it here</button> and fill in its amount.</div>}

        {rows.length ? <div className="overflow-x-auto"><table className="w-full text-sm">
          <thead>{head}</thead>
          <tbody>{rows.map(i => (
            <tr key={i.id} className={`border-t border-line align-middle ${i.status === 'cancelled' ? 'opacity-60' : ''}`}>
              <td className="py-1 pr-2"><input type="date" className="input w-36" disabled={!can} value={i.date || ''} onChange={e => api.patchInvoice(i.id, { date: e.target.value || null })} /></td>
              {tab === 'received' && <td className="pr-2"><span className="flex gap-1">
                <select className="input w-28" aria-label="Who it is from" disabled={!can} value={i.kind} onChange={e => setKind(i, e.target.value as InvoiceKind)}>{INVOICE_KINDS.map(k => <option key={k.id} value={k.id}>{k.label}</option>)}</select>
                {i.kind === 'installer' && m.installers.length > 0
                  ? <select className="input w-40" aria-label="Installer" disabled={!can} value={i.installer_id || ''} onChange={e => { const ins = m.installers.find(x => x.id === e.target.value); api.patchInvoice(i.id, { installer_id: ins?.id || null, party: ins ? ins.company || ins.name : i.party, hst: ins && !ins.hst_no ? 0 : i.hst }); }}>
                      <option value="">Pick installer…</option>{m.installers.map(x => <option key={x.id} value={x.id}>{x.company || x.name || 'Installer'}</option>)}</select>
                  : <TextInput className="w-40" value={i.party} disabled={!can} placeholder={i.kind === 'designer' ? job.designer || 'Name' : 'Name'} list="inv-parties" onChange={v => api.patchInvoice(i.id, { party: v || null })} />}
              </span></td>}
              <td className="pr-2"><TextInput className="w-28" value={i.number} disabled={!can} onChange={v => api.patchInvoice(i.id, { number: v || null })} /></td>
              <td className="pr-2"><NumInput className="w-28" value={i.amount} disabled={!can} onChange={v => api.patchInvoice(i.id, { amount: v ?? 0, hst: hstFor(i, v) })} /></td>
              {tab === 'received' && <td className="pr-2"><CashSplit compact all={i.cash_all} cash={i.cash_part} disabled={!can} cashLabel="Cash" onChange={p => api.patchInvoice(i.id, { cash_all: p.all, cash_part: p.cash, hst: hstFor(i, i.amount, p) })} /></td>}
              <td className="pr-2"><NumInput className="w-24" value={i.hst} disabled={!can} onChange={v => api.patchInvoice(i.id, { hst: v ?? 0 })} /></td>
              <td className="pr-2 text-right font-medium whitespace-nowrap">{money(total(i))}</td>
              {tab === 'sent' && <td className="pr-2 py-1 min-w-64">{(() => {
                const ps = paysOf(i.id), left = r2(total(i) - gotOn(i.id));
                return <div className="space-y-1">
                  {ps.map(p => <div key={p.id} className="flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="whitespace-nowrap">{fmtDay(p.date)} · <b>{label(PAY_METHODS, p.method)}</b>{p.ref ? ` ${p.ref}` : ''} · {money(Number(p.amount || 0))}</span>
                    <PaymentPhotos photos={photos} link={{ payment_id: p.id }} amount={Number(p.amount)} editable={editable && !mo.needsSetup} label="Photo" />
                  </div>)}
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {ps.length > 0 && <span className={left > 0.005 ? 'text-warn' : left < -0.005 ? 'text-bad' : 'text-ok'}>{left > 0.005 ? `${money(left)} left` : left < -0.005 ? `${money(-left)} more than the invoice` : 'Paid in full'}</span>}
                    {can && !mo.needsSetup && i.status !== 'cancelled' && left > 0.005 && <button className="btn-sm" onClick={() => addPaymentFor(i)} title="Record a payment received for this invoice">+ Payment</button>}
                  </div>
                </div>;
              })()}</td>}
              {tab === 'sent' && <td className="pr-2"><input type="date" className="input w-36" disabled={!can} value={i.due_date || ''} onChange={e => api.patchInvoice(i.id, { due_date: e.target.value || null })} /></td>}
              <td className="pr-2"><select className={`input w-32 ${STATUS_TONE[i.status]}`} disabled={!can} value={i.status} onChange={e => setStatus(i, e.target.value as InvoiceStatus)}>{INVOICE_STATUSES.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}</select></td>
              <td className="pr-2"><input type="date" className="input w-36" disabled={!can || i.status === 'unpaid' || i.status === 'cancelled'} value={i.paid_date || ''} onChange={e => api.patchInvoice(i.id, { paid_date: e.target.value || null })} /></td>
              {tab === 'received' && <td className="pr-2">{i.kind === 'installer' && i.installer_id
                ? <span className="text-xs text-muted">Its payments, in Installers</span>
                : <select className={`input w-56 ${!i.cost_id && !i.for_design && (i.status === 'unpaid' || i.status === 'partial') ? 'text-warn' : ''}`} disabled={!can} value={i.for_design ? 'design' : i.cost_id || ''} onChange={e => setCounted(i, e.target.value)}>
                    <option value="">{i.status === 'paid' ? 'This invoice (paid)' : 'Not yet: counts when paid'}</option>
                    <option value="design">Design cost{job.design_fee ? ` · ${money(Number(job.design_fee))}` : ''}</option>
                    {sortedCosts.map(c => <option key={c.id} value={c.id}>{costLabel(c)}</option>)}
                  </select>}</td>}
              <td className="pr-2"><PaymentPhotos photos={photos} link={{ invoice_id: i.id }} amount={total(i)} editable={can} label="File" title="Add a photo or PDF of the invoice" /></td>
              <td className="pr-2"><TextInput className="w-40" value={i.note} disabled={!can} onChange={v => api.patchInvoice(i.id, { note: v || null })} /></td>
              <td className="text-right">{can && <button className="text-bad" title="Delete invoice" onClick={() => confirm(`Delete invoice ${i.number ? '#' + i.number + ' ' : ''}of ${money(total(i))}${m.files.some(f => f.invoice_id === i.id) ? ' and its files' : ''}?`) && api.deleteInvoice(i.id)}>×</button>}</td>
            </tr>))}</tbody>
        </table>
        <datalist id="inv-parties">{parties.map(p => <option key={p} value={p} />)}</datalist>
        </div> : <div className="text-sm text-muted">{tab === 'sent'
          ? 'No invoices sent yet. Add each invoice sent to the client, with its number, date and amount.'
          : 'No invoices received yet. Add every invoice from suppliers, installers, designers or anyone else, with a photo or PDF of it.'}</div>}
        <div className="text-xs text-muted">{tab === 'sent'
          ? <>Type the amount before HST; the HST is worked out at this job&apos;s {r2(rate * 100)}% rate and can be changed. + Payment records money received for an invoice (it also shows under Client payments, where you pick how it was paid and add the cheque photo). An invoice is marked paid once its payments cover it.</>
          : <>A received invoice marked paid counts in the actual cost, before HST. If its cost is already entered on a line (or as the design cost), pick it under &ldquo;Counted in cost as&rdquo; so it is not counted twice. An installer&apos;s invoice is counted through the payments made to that installer. Under &ldquo;Paid how&rdquo;, pick Cash or Mix when all or part of it was paid in cash: there is no HST on that part.</>}</div>
      </>}
    </div>
  );
}
