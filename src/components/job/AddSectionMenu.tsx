'use client';
import { useState } from 'react';
import Link from 'next/link';
import type { LibraryEntry } from '@/lib/types';
import Popover from './Popover';

/**
 * One "Add section" button that opens a searchable list of the section buttons from the library.
 * Picking a section shows its options (Standard, saved presets, a box to keep a new option);
 * the catalogue, a blank section and the library page sit at the bottom.
 */
export default function AddSectionMenu({ library, onAdd, onNewOption, onCatalogue, onBlank, target }: {
  library: LibraryEntry[];
  onAdd: (e: LibraryEntry, presetId?: string) => void;
  onNewOption?: (e: LibraryEntry, name: string) => void;
  onCatalogue: () => void; onBlank: () => void;
  /** Where new sections go, e.g. "CO 1" or "not in budget". */
  target?: string;
}) {
  const [q, setQ] = useState(''); const [openId, setOpenId] = useState<string | null>(null); const [opt, setOpt] = useState('');
  const term = q.trim().toLowerCase();
  const list = library.filter(e => !term || e.name.toLowerCase().includes(term) || (e.presets || []).some(p => p.name.toLowerCase().includes(term)));
  return (
    <Popover panelClass="w-[22rem] max-w-[calc(100vw-2rem)]" button={({ open, toggle }) => (
      <button className="btn-primary inline-flex items-center gap-1.5" aria-expanded={open} onClick={() => { toggle(); setQ(''); setOpenId(null); }}>
        <span className="text-base leading-none">+</span> Add section <span className="text-[10px] opacity-80">▾</span>
      </button>
    )}>
      {close => <>
        <div className="p-2 border-b border-[var(--line)]">
          <input className="input" autoFocus placeholder="Search sections…" value={q} onChange={e => { setQ(e.target.value); setOpenId(null); }} />
          {target && <div className="text-xs text-[var(--muted)] mt-1.5 px-0.5">New sections go on <b className="text-[var(--ink2)]">{target}</b></div>}
        </div>
        <div className="max-h-80 overflow-y-auto py-1">
          {list.map(e => {
            const expanded = openId === e.id || (!!term && list.length === 1);
            const presets = (e.presets || []).filter(p => !term || e.name.toLowerCase().includes(term) || p.name.toLowerCase().includes(term));
            return (
              <div key={e.id}>
                <button className={`menu-item flex items-center justify-between ${expanded ? 'bg-[var(--sunk)]' : ''}`} onClick={() => { setOpenId(expanded ? null : e.id); setOpt(''); }}>
                  <span>{e.name}</span>
                  <span className="text-xs text-[var(--muted)]">{(e.presets || []).length ? `${(e.presets || []).length + 1} options` : ''} {expanded ? '▴' : '▾'}</span>
                </button>
                {expanded && <div className="pl-3 pb-1 border-l-2 border-[var(--accent)] ml-3 my-1">
                  <button className="menu-item font-medium" onClick={() => { close(); onAdd(e); }}>Standard <span className="text-xs font-normal text-[var(--muted)]">· usual items</span></button>
                  {presets.map(p => <button key={p.id} className="menu-item" onClick={() => { close(); onAdd(e, p.id); }}>{p.name}</button>)}
                  {onNewOption && <form className="flex gap-1 px-2 pt-1" onSubmit={ev => { ev.preventDefault(); if (opt.trim()) { onNewOption(e, opt.trim()); setOpt(''); close(); } }}>
                    <input className="input text-xs" placeholder="Keep a new option, e.g. WPC - Fluted" value={opt} onChange={ev => setOpt(ev.target.value)} />
                    <button className="btn-sm" disabled={!opt.trim()}>Add</button>
                  </form>}
                </div>}
              </div>
            );
          })}
          {!list.length && <div className="px-3 py-2 text-sm text-[var(--muted)]">No section matches &quot;{q}&quot;.</div>}
        </div>
        <div className="border-t border-[var(--line)] py-1">
          <button className="menu-item" onClick={() => { close(); onCatalogue(); }}>From the catalogue…</button>
          <button className="menu-item" onClick={() => { close(); onBlank(); }}>Blank section</button>
          <Link className="menu-item text-[var(--muted)]!" href="/library" onClick={close}>Arrange or remove section buttons ↗</Link>
        </div>
      </>}
    </Popover>
  );
}
