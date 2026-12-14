'use client';
// Change orders on a started project: client scope changes that add (or remove) cost and price,
// and internal ones that only move the budget. One can be open at a time; new lines go on it.
import { useState } from 'react';
import { coLabel, coSummary, money } from '@/lib/calc';
import TextInput from '@/components/TextInput';
import type { JobView } from './types';

export default function ChangeOrdersPanel({ v, onNew, onIssue }: { v: JobView; onNew: () => void; onIssue: () => void }) {
  const { d, calc, api, editable, openCO, st, tx } = v;
  const [open, setOpen] = useState(true);
  const cos = [...d.cos].sort((a, b) => a.opened_at.localeCompare(b.opened_at));
  const sum = (id: string) => coSummary(id, d.sections, d.lines, calc.act, d.job, st);
  const issuedClient = cos.filter(c => c.issued && c.type === 'client').reduce((a, c) => a + Number(c.price || 0), 0);

  return (
    <div className="card space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <button className="label" onClick={() => setOpen(!open)}>{open ? '▾' : '▸'} Change orders ({cos.length})</button>
        <span className="text-sm text-[var(--ink2)]">Contract {money(tx(Number(d.job.contract || 0)))}{issuedClient ? ` + change orders ${money(tx(issuedClient))} = ${money(tx(calc.contractTotal))}` : ''}</span>
        {editable && !openCO && <button className="btn-primary ml-auto" onClick={onNew}>+ New change order</button>}
      </div>
      {open && <>
        {!cos.length && <p className="text-sm text-[var(--muted)]">No change orders yet. When the client asks for a change in scope, click <b>+ New change order</b>, then add sections or lines: they go on the change order, not the original budget. Use a negative quantity for removed scope. Issue it with the price agreed with the client and it is added to the contract.</p>}
        {cos.length > 0 && <div className="overflow-x-auto"><table className="w-full text-sm">
          <thead><tr className="text-left text-[var(--muted)]">
            <th className="th">#</th><th className="th">What changed</th><th className="th">Status</th><th className="th text-right">Cost (budget)</th><th className="th text-right">Price to client</th><th className="th text-right">Actual spent</th><th className="th"></th>
          </tr></thead>
          <tbody>{cos.map(c => { const s = sum(c.id); return (
            <tr key={c.id} className="border-t">
              <td className="td font-medium whitespace-nowrap">{coLabel(d.cos, c.id)}</td>
              <td className="td min-w-[14rem]"><TextInput value={c.note} disabled={!editable} placeholder="e.g. Add cladding on the rear wall" onChange={note => api.patchCO(c.id, { note: note || null })} /></td>
              <td className="td whitespace-nowrap">{c.issued ? `Issued ${c.issued} · ${c.type === 'client' ? 'client' : 'internal'}` : <span className="pill bg-indigo-100 text-indigo-800">Open · {s.lines} line{s.lines === 1 ? '' : 's'}</span>}</td>
              <td className="td text-right">{money(tx(s.cost))}</td>
              <td className="td text-right">{c.issued ? (c.type === 'client' ? <b>{money(tx(Number(c.price || 0)))}</b> : <span className="text-[var(--muted)]">internal</span>) : <span className="text-[var(--muted)]" title="Cost with the job's markup, contingency and commission">suggested {money(tx(s.suggested))}</span>}</td>
              <td className="td text-right">{money(tx(s.actual))}</td>
              <td className="td text-right whitespace-nowrap">{editable && !c.issued && <>
                <button className="btn-sm" onClick={onIssue}>Issue…</button>{' '}
                <button className="btn-sm text-red-700" onClick={() => confirm(`Discard ${coLabel(d.cos, c.id)} and everything on it?`) && api.deleteCO(c.id)}>Discard</button>
              </>}</td>
            </tr>); })}</tbody>
        </table></div>}
      </>}
    </div>
  );
}
