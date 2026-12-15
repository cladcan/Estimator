'use client';
// Photos of a cheque, bank draft or receipt kept with one payment or cost. Thumbnails in the row;
// tap one to see it full size. On a phone, "+ Photo" offers the camera as well as the photo library.
import { useEffect, useState } from 'react';
import { isImage, type PhotoLink, type Photos } from '@/hooks/useMoney';
import type { Attachment } from '@/lib/types';

export default function PaymentPhotos({ photos, link, amount, editable, label = 'Photo', title = 'Add a photo of the cheque, bank draft or receipt (or a PDF)' }: {
  photos: Photos; link: PhotoLink; amount?: number; editable: boolean; label?: string; title?: string;
}) {
  const { files, thumbs, api } = photos;
  const mine = files.filter(f =>
    link.invoice_id ? f.invoice_id === link.invoice_id
    : link.payment_id ? f.payment_id === link.payment_id
      : link.installer_payment_id ? f.installer_payment_id === link.installer_payment_id
        : link.cost_id ? f.cost_id === link.cost_id
          : link.for_design ? !!f.for_design : false);
  const [shown, setShown] = useState<number | null>(null);
  const images = mine.filter(isImage);

  return <span className="flex flex-wrap items-center gap-1">
    {mine.map(a => isImage(a)
      ? <button key={a.id} className="h-9 w-12 overflow-hidden rounded border border-line bg-track shrink-0" title={a.name} aria-label={`View ${a.name}`} onClick={() => setShown(images.indexOf(a))}>
          {thumbs[a.id] ? <img src={thumbs[a.id]} alt="" className="h-full w-full object-cover" /> : <span className="text-xs">🖼️</span>}
        </button>
      : <button key={a.id} className="text-accent underline text-xs" title={a.name} onClick={() => api.view(a)}>📄 PDF</button>)}
    {editable && <label className="btn-sm cursor-pointer whitespace-nowrap" title={title}>+ {label}
      <input type="file" multiple accept="image/*,application/pdf" className="hidden" onChange={e => { const f = e.target.files; if (f?.length) api.attach(Array.from(f), link, amount); e.target.value = ''; }} /></label>}
    {shown != null && images[shown] && <Viewer list={images} at={shown} thumbs={thumbs} editable={editable} onAt={setShown} onClose={() => setShown(null)}
      onOpen={api.view} onDelete={a => { if (confirm(`Delete this photo (${a.name})? It is removed for good.`)) { api.removeFile(a); setShown(null); } }} />}
  </span>;
}

function Viewer({ list, at, thumbs, editable, onAt, onClose, onOpen, onDelete }: {
  list: Attachment[]; at: number; thumbs: Record<string, string>; editable: boolean;
  onAt: (i: number) => void; onClose: () => void; onOpen: (a: Attachment) => void; onDelete: (a: Attachment) => void;
}) {
  const a = list[at];
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight' && at < list.length - 1) onAt(at + 1);
      if (e.key === 'ArrowLeft' && at > 0) onAt(at - 1);
    };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [at, list.length, onAt, onClose]);
  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-black/85 p-4" role="dialog" aria-label={a.name} onClick={onClose}>
      {thumbs[a.id] ? <img src={thumbs[a.id]} alt={a.name} className="max-h-[78vh] max-w-full rounded object-contain" onClick={e => e.stopPropagation()} />
        : <div className="text-white">Loading…</div>}
      <div className="flex flex-wrap items-center justify-center gap-2 text-sm text-white" onClick={e => e.stopPropagation()}>
        {list.length > 1 && <button className="btn-sm" disabled={at === 0} onClick={() => onAt(at - 1)}>‹ Prev</button>}
        <span className="opacity-80">{a.name}{list.length > 1 ? ` · ${at + 1} of ${list.length}` : ''}{a.created_by ? ` · added by ${a.created_by}` : ''}</span>
        {list.length > 1 && <button className="btn-sm" disabled={at === list.length - 1} onClick={() => onAt(at + 1)}>Next ›</button>}
        <button className="btn-sm" onClick={() => onOpen(a)}>Open full size</button>
        {editable && <button className="btn-sm text-bad" onClick={() => onDelete(a)}>Delete</button>}
        <button className="btn-sm" onClick={onClose}>Close</button>
      </div>
    </div>
  );
}
