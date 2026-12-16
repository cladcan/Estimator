'use client';
// Money in and out of one job: client payments, installers, payments to installers, and which
// payments and costs have a receipt on file. Kept apart from useJob so a database that has not
// run supabase/add-payments.sql yet still opens every job.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { newId, r2 } from '@/lib/calc';
import type { Attachment, Installer, InstallerPayment, Invoice, Payment } from '@/lib/types';

export type MoneyData = { payments: Payment[]; installers: Installer[]; instPays: InstallerPayment[]; files: Attachment[]; invoices: Invoice[] };
const EMPTY: MoneyData = { payments: [], installers: [], instPays: [], files: [], invoices: [] };
const BUCKET = 'invoices';
export const safeName = (n: string) => n.replace(/[^\w.\- ]+/g, '_').slice(-120) || 'file';
export type PhotoLink = { payment_id?: string; installer_payment_id?: string; cost_id?: string; for_design?: boolean; invoice_id?: string };
const missing = (m: string) => /relation|does not exist|schema cache|column/i.test(m);

export function useMoney(jobId: string) {
  const [m, setM] = useState<MoneyData>(EMPTY);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [needsSetup, setNeedsSetup] = useState(false);
  /** true until supabase/add-invoice-register.sql has been run. */
  const [invoicesNeedSetup, setInvoicesNeedSetup] = useState(false);
  const [busy, setBusy] = useState('');
  /** Short-lived links to show each photo as a thumbnail, by attachment id. */
  const [thumbs, setThumbs] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    const [p, i, ip, f, inv] = await Promise.all([
      supabase.from('payments').select('*').eq('job_id', jobId).order('date').order('created_at'),
      supabase.from('installers').select('*').eq('job_id', jobId).order('pos'),
      supabase.from('installer_payments').select('*').eq('job_id', jobId).order('date').order('created_at'),
      supabase.from('attachments').select('*').eq('job_id', jobId),
      supabase.from('invoices').select('*').eq('job_id', jobId).order('date').order('created_at'),
    ]);
    if (inv.error) { if (missing(inv.error.message)) setInvoicesNeedSetup(true); else setError(inv.error.message); } else setInvoicesNeedSetup(false);
    const err = [p, i, ip].find(r => r.error)?.error;
    if (err) { if (missing(err.message)) setNeedsSetup(true); else setError(err.message); }
    setM({ payments: (p.data || []) as Payment[], installers: (i.data || []) as Installer[], instPays: (ip.data || []) as InstallerPayment[], files: (f.data || []) as Attachment[], invoices: (inv.data || []) as Invoice[] });
    setLoaded(true);
  }, [jobId]);

  useEffect(() => {
    load();
    const ch = supabase.channel('money-' + jobId);
    let t: ReturnType<typeof setTimeout> | undefined;
    const later = () => { clearTimeout(t); t = setTimeout(load, 800); };
    for (const tb of ['payments', 'installers', 'installer_payments', 'attachments', 'invoices']) ch.on('postgres_changes', { event: '*', schema: 'public', table: tb, filter: `job_id=eq.${jobId}` }, later);
    ch.subscribe();
    return () => { clearTimeout(t); supabase.removeChannel(ch); };
  }, [jobId, load]);

  const write = useCallback(async (q: PromiseLike<{ error: { message: string } | null }>) => {
    const { error } = await q; if (error) { setError(error.message); await load(); } else setError('');
  }, [load]);

  // Payments are deleted with their photos: the records go by cascade, the files are removed here.
  const mRef = useRef(m);
  useEffect(() => { mRef.current = m; }, [m]);
  const dropFiles = useCallback(async (pick: (f: Attachment) => boolean) => {
    const paths = mRef.current.files.filter(pick).map(f => f.path);
    if (paths.length) await supabase.storage.from(BUCKET).remove(paths);
  }, []);

  /**
   * Keep a sent invoice's status in step with the client payments linked to it: paid once they cover its total
   * (paid on the last payment's date), partly paid before that, unpaid when none is linked any more.
   * A cancelled invoice is left alone.
   */
  const syncInvoices = useCallback((ids: (string | null | undefined)[], payments: Payment[], changed?: Partial<Invoice>) => {
    for (const id of new Set(ids.filter(Boolean) as string[])) {
      const found = mRef.current.invoices.find(i => i.id === id);
      const inv = found && changed ? { ...found, ...changed } : found;
      if (!inv || inv.direction !== 'sent' || inv.status === 'cancelled') continue;
      const mine = payments.filter(p => p.invoice_id === id);
      const got = r2(mine.reduce((a, p) => a + Number(p.amount || 0), 0));
      const due = r2(Number(inv.amount || 0) + Number(inv.hst || 0));
      const status = mine.length && got >= due - 0.005 ? 'paid' : got > 0 ? 'partial' : 'unpaid';
      const paid_date = status === 'paid' ? mine.map(p => p.date).sort().pop() || null : null;
      if (status === inv.status && paid_date === inv.paid_date) continue;
      setM(x => ({ ...x, invoices: x.invoices.map(r => r.id === id ? { ...r, status, paid_date } : r) }));
      write(supabase.from('invoices').update({ status, paid_date }).eq('id', id));
    }
  }, [write]);

  const api = useMemo(() => ({
    addPayment: (p: Partial<Payment>) => {
      const row: Payment = { id: newId('pay'), job_id: jobId, date: new Date().toISOString().slice(0, 10), amount: 0, hst: 0, method: 'etransfer', kind: 'progress', ref: null, note: null, ...p };
      if (!row.invoice_id) delete row.invoice_id; // works before add-payment-invoices.sql is run
      setM(x => ({ ...x, payments: [...x.payments, row] }));
      const done = write(supabase.from('payments').insert(row));
      if (row.invoice_id) syncInvoices([row.invoice_id], [...mRef.current.payments, row]);
      return done;
    },
    patchPayment: (id: string, p: Partial<Payment>) => {
      const old = mRef.current.payments.find(r => r.id === id);
      const next = mRef.current.payments.map(r => r.id === id ? { ...r, ...p } : r);
      setM(x => ({ ...x, payments: x.payments.map(r => r.id === id ? { ...r, ...p } : r) }));
      const done = write(supabase.from('payments').update(p).eq('id', id));
      if ('invoice_id' in p || 'amount' in p || 'date' in p) syncInvoices([old?.invoice_id, p.invoice_id ?? old?.invoice_id], next);
      return done;
    },
    deletePayment: async (id: string) => {
      const old = mRef.current.payments.find(r => r.id === id);
      await dropFiles(f => f.payment_id === id); setM(x => ({ ...x, payments: x.payments.filter(r => r.id !== id) }));
      const done = write(supabase.from('payments').delete().eq('id', id));
      if (old?.invoice_id) syncInvoices([old.invoice_id], mRef.current.payments.filter(r => r.id !== id));
      return done;
    },
    addInstaller: (p: Partial<Installer> = {}) => {
      const row: Installer = { id: newId('ins'), job_id: jobId, pos: Date.now(), name: '', company: null, phone: null, email: null, hst_no: null, wsib: null, agreed: null, agreed_tax_in: false, basis: null, start_date: null, end_date: null, note: null, ...p };
      setM(x => ({ ...x, installers: [...x.installers, row] })); return write(supabase.from('installers').insert(row));
    },
    patchInstaller: (id: string, p: Partial<Installer>) => { setM(x => ({ ...x, installers: x.installers.map(r => r.id === id ? { ...r, ...p } : r) })); return write(supabase.from('installers').update(p).eq('id', id)); },
    deleteInstaller: async (id: string) => { const ids = new Set(mRef.current.instPays.filter(p => p.installer_id === id).map(p => p.id)); await dropFiles(f => !!f.installer_payment_id && ids.has(f.installer_payment_id)); setM(x => ({ ...x, installers: x.installers.filter(r => r.id !== id), instPays: x.instPays.filter(r => r.installer_id !== id) })); return write(supabase.from('installers').delete().eq('id', id)); },
    addInstPay: (installer_id: string, p: Partial<InstallerPayment> = {}) => {
      const row: InstallerPayment = { id: newId('ip'), job_id: jobId, installer_id, date: new Date().toISOString().slice(0, 10), amount: 0, hst: 0, method: 'etransfer', ref: null, note: null, ...p };
      setM(x => ({ ...x, instPays: [...x.instPays, row] })); return write(supabase.from('installer_payments').insert(row));
    },
    patchInstPay: (id: string, p: Partial<InstallerPayment>) => { setM(x => ({ ...x, instPays: x.instPays.map(r => r.id === id ? { ...r, ...p } : r) })); return write(supabase.from('installer_payments').update(p).eq('id', id)); },
    deleteInstPay: async (id: string) => { await dropFiles(f => f.installer_payment_id === id); setM(x => ({ ...x, instPays: x.instPays.filter(r => r.id !== id) })); return write(supabase.from('installer_payments').delete().eq('id', id)); },

    addInvoice: (p: Partial<Invoice>) => {
      const row: Invoice = { id: newId('inv'), job_id: jobId, direction: 'received', kind: 'supplier', party: null, installer_id: null, number: null, date: new Date().toISOString().slice(0, 10), due_date: null, amount: 0, hst: 0, status: 'unpaid', paid_date: null, cost_id: null, for_design: false, note: null, ...p };
      setM(x => ({ ...x, invoices: [...x.invoices, row] })); return write(supabase.from('invoices').insert(row));
    },
    patchInvoice: (id: string, p: Partial<Invoice>) => {
      setM(x => ({ ...x, invoices: x.invoices.map(r => r.id === id ? { ...r, ...p } : r) }));
      const done = write(supabase.from('invoices').update(p).eq('id', id));
      // A new total changes whether the payments linked to it cover it.
      if (('amount' in p || 'hst' in p) && mRef.current.payments.some(x => x.invoice_id === id)) syncInvoices([id], mRef.current.payments, p);
      return done;
    },
    deleteInvoice: async (id: string) => { await dropFiles(f => f.invoice_id === id); setM(x => ({ ...x, invoices: x.invoices.filter(r => r.id !== id), payments: x.payments.map(p => p.invoice_id === id ? { ...p, invoice_id: null } : p) })); return write(supabase.from('invoices').delete().eq('id', id)); },

    /** Keep photos (cheque, bank draft, receipt) or PDFs with a client payment, an installer payment, a cost or the design cost. */
    attach: async (files: FileList | File[], link: PhotoLink, amount?: number) => {
      const list = Array.from(files); if (!list.length) return;
      for (const [i, raw] of list.entries()) {
        setBusy(list.length > 1 ? `Uploading photo ${i + 1} of ${list.length}…` : 'Uploading photo…');
        const file = await shrinkImage(raw);
        const id = newId('a'); const path = `${jobId}/${id}-${safeName(file.name)}`;
        const up = await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type || undefined });
        if (up.error) { setBusy(''); setError(`Upload failed: ${up.error.message}`); return; }
        const row = { id, job_id: jobId, cost_id: null, path, name: file.name, mime: file.type || null, size: file.size, date: new Date().toISOString().slice(0, 10), amount: amount ?? null, source: 'payment-photo', ...link };
        const { error } = await supabase.from('attachments').insert(row);
        if (error) {
          await supabase.storage.from(BUCKET).remove([path]); setBusy('');
          if (link.invoice_id && missing(error.message)) { setError('Invoice files are not set up yet: run supabase/add-invoice-register.sql in Supabase.'); return; }
          setError(link.for_design && missing(error.message) ? 'Design cost photos are not set up yet: run supabase/add-payment-photos.sql in Supabase.' : `Upload failed: ${error.message}`); return;
        }
      }
      setBusy(''); setError(''); await load();
    },
    /** Delete a photo for good: the file and its record. */
    removeFile: async (a: Attachment) => {
      setM(x => ({ ...x, files: x.files.filter(f => f.id !== a.id) }));
      const s = await supabase.storage.from(BUCKET).remove([a.path]);
      if (s.error) { setError(`Could not delete ${a.name}: ${s.error.message}`); await load(); return; }
      return write(supabase.from('attachments').delete().eq('id', a.id));
    },
    view: async (a: Attachment) => {
      const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(a.path, 300);
      if (error || !data) { setError(`Could not open ${a.name}: ${error?.message}`); return; }
      window.open(data.signedUrl, '_blank', 'noopener');
    },
    reload: load,
  }), [jobId, write, load, dropFiles, syncInvoices]);

  useEffect(() => {
    const need = m.files.filter(f => isImage(f) && !thumbs[f.id]);
    if (!need.length) return;
    let live = true;
    supabase.storage.from(BUCKET).createSignedUrls(need.map(f => f.path), 3600).then(({ data }) => {
      if (!live || !data) return;
      const add: Record<string, string> = {};
      data.forEach((d, i) => { if (d.signedUrl) add[need[i].id] = d.signedUrl; });
      setThumbs(t => ({ ...t, ...add }));
    });
    return () => { live = false; };
  }, [m.files, thumbs]);

  // A cost counts as backed by a receipt when a photo is kept with it, or an invoice in the register says it is counted there.
  const receiptCostIds = useMemo(() => new Set([...m.files.map(f => f.cost_id), ...m.invoices.filter(i => i.status !== 'cancelled').map(i => i.cost_id)].filter(Boolean) as string[]), [m.files, m.invoices]);
  return { m, loaded, error, needsSetup, invoicesNeedSetup, api, receiptCostIds, thumbs, busy };
}
export type MoneyApi = ReturnType<typeof useMoney>['api'];
export type Photos = { files: Attachment[]; thumbs: Record<string, string>; busy: string; api: MoneyApi };

export const isImage = (a: Pick<Attachment, 'mime' | 'name'>) => (a.mime ? a.mime.startsWith('image/') : /\.(jpe?g|png|webp|gif|heic)$/i.test(a.name));

/** Phone photos are often 4–12 MB. Scale them to at most 2400 px on the long side (a cheque stays easy to read) and save as JPEG. */
export async function shrinkImage(file: File): Promise<File> {
  if (!/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type) || typeof createImageBitmap === 'undefined') return file;
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const max = 2400, k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    if (k === 1 && file.size < 1.5e6) { bmp.close(); return file; }
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height); bmp.close();
    const blob = await new Promise<Blob | null>(r => c.toBlob(r, 'image/jpeg', 0.85));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
  } catch { return file; }
}
