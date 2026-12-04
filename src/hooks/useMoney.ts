'use client';
// Money in and out of one job: client payments, installers, payments to installers, and which
// payments and costs have a receipt on file. Kept apart from useJob so a database that has not
// run supabase/add-payments.sql yet still opens every job.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { newId } from '@/lib/calc';
import type { Attachment, Installer, InstallerPayment, Payment } from '@/lib/types';

export type MoneyData = { payments: Payment[]; installers: Installer[]; instPays: InstallerPayment[]; files: Attachment[] };
const EMPTY: MoneyData = { payments: [], installers: [], instPays: [], files: [] };
const BUCKET = 'invoices';
const safeName = (n: string) => n.replace(/[^\w.\- ]+/g, '_').slice(-120) || 'file';
const missing = (m: string) => /relation|does not exist|schema cache|column/i.test(m);

export function useMoney(jobId: string) {
  const [m, setM] = useState<MoneyData>(EMPTY);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [needsSetup, setNeedsSetup] = useState(false);

  const load = useCallback(async () => {
    const [p, i, ip, f] = await Promise.all([
      supabase.from('payments').select('*').eq('job_id', jobId).order('date').order('created_at'),
      supabase.from('installers').select('*').eq('job_id', jobId).order('pos'),
      supabase.from('installer_payments').select('*').eq('job_id', jobId).order('date').order('created_at'),
      supabase.from('attachments').select('*').eq('job_id', jobId),
    ]);
    const err = [p, i, ip].find(r => r.error)?.error;
    if (err) { if (missing(err.message)) setNeedsSetup(true); else setError(err.message); }
    setM({ payments: (p.data || []) as Payment[], installers: (i.data || []) as Installer[], instPays: (ip.data || []) as InstallerPayment[], files: (f.data || []) as Attachment[] });
    setLoaded(true);
  }, [jobId]);

  useEffect(() => {
    load();
    const ch = supabase.channel('money-' + jobId);
    let t: ReturnType<typeof setTimeout> | undefined;
    const later = () => { clearTimeout(t); t = setTimeout(load, 800); };
    for (const tb of ['payments', 'installers', 'installer_payments', 'attachments']) ch.on('postgres_changes', { event: '*', schema: 'public', table: tb, filter: `job_id=eq.${jobId}` }, later);
    ch.subscribe();
    return () => { clearTimeout(t); supabase.removeChannel(ch); };
  }, [jobId, load]);

  const write = useCallback(async (q: PromiseLike<{ error: { message: string } | null }>) => {
    const { error } = await q; if (error) { setError(error.message); await load(); } else setError('');
  }, [load]);

  const api = useMemo(() => ({
    addPayment: (p: Partial<Payment>) => {
      const row: Payment = { id: newId('pay'), job_id: jobId, date: new Date().toISOString().slice(0, 10), amount: 0, hst: 0, method: 'etransfer', kind: 'progress', ref: null, note: null, ...p };
      setM(x => ({ ...x, payments: [...x.payments, row] })); return write(supabase.from('payments').insert(row));
    },
    patchPayment: (id: string, p: Partial<Payment>) => { setM(x => ({ ...x, payments: x.payments.map(r => r.id === id ? { ...r, ...p } : r) })); return write(supabase.from('payments').update(p).eq('id', id)); },
    deletePayment: (id: string) => { setM(x => ({ ...x, payments: x.payments.filter(r => r.id !== id) })); return write(supabase.from('payments').delete().eq('id', id)); },
    addInstaller: () => {
      const row: Installer = { id: newId('ins'), job_id: jobId, pos: Date.now(), name: '', company: null, phone: null, email: null, hst_no: null, wsib: null, agreed: null, agreed_tax_in: false, basis: null, start_date: null, end_date: null, note: null };
      setM(x => ({ ...x, installers: [...x.installers, row] })); return write(supabase.from('installers').insert(row));
    },
    patchInstaller: (id: string, p: Partial<Installer>) => { setM(x => ({ ...x, installers: x.installers.map(r => r.id === id ? { ...r, ...p } : r) })); return write(supabase.from('installers').update(p).eq('id', id)); },
    deleteInstaller: (id: string) => { setM(x => ({ ...x, installers: x.installers.filter(r => r.id !== id), instPays: x.instPays.filter(r => r.installer_id !== id) })); return write(supabase.from('installers').delete().eq('id', id)); },
    addInstPay: (installer_id: string, p: Partial<InstallerPayment> = {}) => {
      const row: InstallerPayment = { id: newId('ip'), job_id: jobId, installer_id, date: new Date().toISOString().slice(0, 10), amount: 0, hst: 0, method: 'etransfer', ref: null, note: null, ...p };
      setM(x => ({ ...x, instPays: [...x.instPays, row] })); return write(supabase.from('installer_payments').insert(row));
    },
    patchInstPay: (id: string, p: Partial<InstallerPayment>) => { setM(x => ({ ...x, instPays: x.instPays.map(r => r.id === id ? { ...r, ...p } : r) })); return write(supabase.from('installer_payments').update(p).eq('id', id)); },
    deleteInstPay: (id: string) => { setM(x => ({ ...x, instPays: x.instPays.filter(r => r.id !== id) })); return write(supabase.from('installer_payments').delete().eq('id', id)); },

    /** Keep a receipt photo or PDF with a client payment or an installer payment. */
    attach: async (file: File, link: { payment_id?: string; installer_payment_id?: string }, amount?: number) => {
      const id = newId('a'); const path = `${jobId}/${id}-${safeName(file.name)}`;
      const up = await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type || undefined });
      if (up.error) { setError(`Upload failed: ${up.error.message}`); return; }
      const row = { id, job_id: jobId, cost_id: null, path, name: file.name, mime: file.type || null, size: file.size, date: new Date().toISOString().slice(0, 10), amount: amount ?? null, source: 'upload', ...link };
      const { error } = await supabase.from('attachments').insert(row);
      if (error) { await supabase.storage.from(BUCKET).remove([path]); setError(`Upload failed: ${error.message}`); return; }
      await load();
    },
    view: async (a: Attachment) => {
      const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(a.path, 300);
      if (error || !data) { setError(`Could not open ${a.name}: ${error?.message}`); return; }
      window.open(data.signedUrl, '_blank', 'noopener');
    },
    reload: load,
  }), [jobId, write, load]);

  const receiptCostIds = useMemo(() => new Set(m.files.map(f => f.cost_id).filter(Boolean) as string[]), [m.files]);
  return { m, loaded, error, needsSetup, api, receiptCostIds };
}
export type MoneyApi = ReturnType<typeof useMoney>['api'];
