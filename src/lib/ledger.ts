// Every cost, client payment and installer payment, read once and shaped as ledger entries.
// Used by the Jobs home (for its figures) and the Transactions page (to list them).
import { supabase } from '@/lib/supabase';
import { countsFromInvoice } from '@/lib/calc';
import { INVOICE_CATEGORY, INVOICE_KINDS, PAY_KINDS, PAY_METHODS, type Installer, type InstallerPayment, type Invoice, type Payment } from '@/lib/types';
import type { Entry } from '@/components/ActivityLog';

type CostRec = { id: string; job_id: string; name: string | null; date: string | null; amount: number; type: string | null };
type LineRec = { id: string; job_id: string; name: string | null; act_date: string | null; act_amount: number; type: string | null };

const label = (list: { id: string; label: string }[], id: string | null | undefined) => list.find(x => x.id === id)?.label || id || '';

/** Read a whole table past Supabase's 1000-row page. */
export async function fetchAll<T>(build: (from: number, to: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>): Promise<{ data: T[]; error: string | null }> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await build(from, from + 999);
    if (error) return { data: out, error: error.message };
    out.push(...((data || []) as T[])); if (!data || data.length < 1000) return { data: out, error: null };
  }
}

export type Ledger = {
  /** Client payments, installer payments and installers; false when those tables can't be read. */
  money: { pays: Payment[]; ips: InstallerPayment[]; ins: Installer[] } | false;
  /** "Inv #123" for each invoice sent to a client, to show which invoice a payment pays. */
  invNo: Map<string, string>;
  /** Every cost of a job, before tax: cost entries, actuals typed on a line, installer payments and paid received invoices. */
  costs: Entry[];
};

export async function loadLedger(): Promise<Ledger> {
  const [p, ip, ins, co, li, inv] = await Promise.all([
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
  return {
    money: p.error || ip.error || ins.error ? false : { pays: p.data, ips: ip.data, ins: ins.data },
    invNo: new Map((inv.error ? [] : inv.data).filter(x => x.direction === 'sent').map(x => [x.id, x.number ? `Inv #${x.number}` : 'Invoice'])),
    costs: [
      ...co.data.map(x => ({ id: x.id, job_id: x.job_id, date: x.date, what: x.name || '', type: x.type || 'Other', amount: Number(x.amount) || 0 })),
      ...li.data.map(x => ({ id: 'l-' + x.id, job_id: x.job_id, date: x.act_date, what: x.name || '', type: x.type || 'Other', amount: Number(x.act_amount) || 0 })),
      // Every payment to an installer is a cost of the job, before HST.
      ...(ip.error ? [] : ip.data).map(x => ({ id: 'ip-' + x.id, job_id: x.job_id, date: x.date, what: `Installer: ${insLabel.get(x.installer_id) || 'installer'}`, type: 'Labour', amount: (Number(x.amount) || 0) - (Number(x.hst) || 0) })),
      ...(inv.error ? [] : inv.data).filter(countsFromInvoice).map(x => ({ id: 'inv-' + x.id, job_id: x.job_id, date: x.paid_date || x.date, what: [INVOICE_KINDS.find(k => k.id === x.kind)?.label, x.party, x.number && '#' + x.number].filter(Boolean).join(' · '), type: INVOICE_CATEGORY[x.kind] || 'Other', amount: Number(x.amount) || 0 })),
    ],
  };
}

/** Client payments as ledger entries: kind, the invoice it pays and its reference. */
export const payEntries = (xs: Payment[], invNo: Map<string, string>): Entry[] => xs.map(x => ({ id: x.id, job_id: x.job_id, date: x.date, type: '', amount: Number(x.amount) || 0, method: label(PAY_METHODS, x.method),
  what: [label(PAY_KINDS, x.kind), x.invoice_id && invNo.get(x.invoice_id), x.ref].filter(Boolean).join(' · ') }));
/** Installer payments as ledger entries, named by installer. */
export const outEntries = (xs: InstallerPayment[], ins: Installer[]): Entry[] => { const n = new Map(ins.map(i => [i.id, [i.name, i.company].filter(Boolean).join(', ')]));
  return xs.map(x => ({ id: x.id, job_id: x.job_id, date: x.date, type: '', amount: Number(x.amount) || 0, method: label(PAY_METHODS, x.method), what: n.get(x.installer_id) || 'Installer' })); };
