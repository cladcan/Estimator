'use client';
// The installer directory: each installer once, with contact, expertise, HST #, WSIB # and the current WSIB
// certificate with its expiry date. Jobs pick their installers from here instead of typing them again.
import Breadcrumb from '@/components/Breadcrumb';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { supabase } from '@/lib/supabase';
import { wsibStatus } from '@/lib/calc';
import type { InstallerProfile } from '@/lib/types';
import { useApp } from '@/components/AuthGate';
import TextInput from '@/components/TextInput';
import WsibBadge from '@/components/installers/WsibBadge';
import { DIRECTORY_SETUP, useInstallerProfiles, type ProfilesApi } from '@/hooks/useInstallerProfiles';

type JobLink = { profile_id: string; job_id: string; jobs: { ref: string | null; name: string } | null };
type Filter = 'all' | 'attention' | 'inactive';

export default function InstallersPage() {
  const { can } = useApp(); const canEdit = can('jobs', 'edit');
  const { list, loaded, needsSetup, error, busy, thumbs, api } = useInstallerProfiles();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [open, setOpen] = useState<string | null>(null);
  const [links, setLinks] = useState<JobLink[]>([]);
  useEffect(() => {
    supabase.from('installers').select('profile_id, job_id, jobs(ref, name)').not('profile_id', 'is', null)
      .then(({ data }) => setLinks((data || []) as unknown as JobLink[]));
  }, [list.length]);

  const needsLook = (r: InstallerProfile) => { const s = wsibStatus(r.wsib_expiry).state; return s !== 'ok' || !r.wsib_path; };
  const active = list.filter(r => r.active);
  const counts = {
    expired: active.filter(r => wsibStatus(r.wsib_expiry).state === 'expired').length,
    soon: active.filter(r => wsibStatus(r.wsib_expiry).state === 'soon').length,
    missing: active.filter(r => !r.wsib_path || !r.wsib_expiry).length,
  };
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return list
      .filter(r => filter === 'inactive' ? !r.active : r.active && (filter === 'all' || needsLook(r)))
      .filter(r => !t || [r.name, r.company, r.expertise, r.phone, r.email, r.hst_no, r.wsib_no].some(v => (v || '').toLowerCase().includes(t)))
      .sort((a, b) => (a.name || '~').localeCompare(b.name || '~'));
  }, [list, q, filter]);

  return (
    <div className="space-y-4 max-w-6xl">
      <section className="hero hero-slim"><div className="hero-head space-y-2 pt-1"><Breadcrumb items={[{ label: 'Installers' }]} /><div><h1 className="hero-title">Installers</h1><p className="hero-sub">Everyone who installs for you, kept once: contact, expertise, HST # and WSIB clearance. Jobs pick installers from this list.</p></div></div></section>
      {needsSetup && <div className="card text-sm text-warn">{DIRECTORY_SETUP}</div>}
      {error && <div className="text-sm text-bad">{error}</div>}
      {busy && <div className="text-sm text-ink2">{busy}</div>}
      {!needsSetup && <>
        {(counts.expired + counts.soon + counts.missing) > 0 && <div className="card text-sm flex flex-wrap gap-3 items-center">
          <b>WSIB to check:</b>
          {counts.expired > 0 && <span className="pill tone-red">{counts.expired} expired</span>}
          {counts.soon > 0 && <span className="pill tone-amber">{counts.soon} expiring within 30 days</span>}
          {counts.missing > 0 && <span className="pill tone-gray">{counts.missing} missing a certificate or expiry date</span>}
          <button className="btn-sm" onClick={() => setFilter('attention')}>Show them</button>
        </div>}
        <div className="flex flex-wrap items-center gap-2">
          <input className="input w-64" placeholder="Search name, company, expertise…" value={q} onChange={e => setQ(e.target.value)} />
          <span className="seg-group" role="group" aria-label="Show">
            {([['all', 'Active'], ['attention', 'WSIB to check'], ['inactive', 'Inactive']] as const).map(([id, l]) =>
              <button key={id} className={`seg seg-sm ${filter === id ? 'seg-on' : ''}`} onClick={() => setFilter(id)}>{l}</button>)}
          </span>
          <span className="mr-auto" />
          {canEdit && <button className="btn-primary" onClick={async () => { const r = await api.add(); setFilter('all'); setQ(''); setOpen(r.id); }}>+ Installer</button>}
        </div>
        {shown.map(r => {
          const jobs = links.filter(l => l.profile_id === r.id);
          return (
            <div key={r.id} className="card p-0">
              <div className="flex flex-wrap items-center gap-2 px-3 py-2">
              <button className="flex flex-1 flex-wrap items-center gap-2 text-left min-w-0" onClick={() => setOpen(open === r.id ? null : r.id)}>
                <span className="chev text-muted" data-open={open === r.id} aria-hidden="true">▸</span>
                <span className="font-medium">{r.name || <span className="text-muted">New installer</span>}</span>
                {r.company && <span className="text-sm text-ink2">{r.company}</span>}
                {r.expertise && <span className="text-xs text-muted">{r.expertise}</span>}
                <span className="ml-auto flex flex-wrap items-center gap-2">
                  {r.hst_no ? <span className="pill tone-blue">HST #</span> : <span className="pill tone-gray">No HST #</span>}
                  <WsibBadge expiry={r.wsib_expiry} hasCert={!!r.wsib_path} />
                  {jobs.length > 0 && <span className="text-xs text-muted">{jobs.length} job{jobs.length > 1 ? 's' : ''}</span>}
                </span>
              </button>
              <span className="flex gap-1">
                <button className="btn-sm" onClick={() => setOpen(open === r.id ? null : r.id)}>{open === r.id ? 'Close' : canEdit ? 'Edit' : 'View'}</button>
                {canEdit && <button className="btn-sm text-bad" title="Remove from the list" onClick={() => confirm(`Remove ${r.name || 'this installer'} from the list? Jobs keep the details already copied to them.`) && api.remove(r)}>Remove</button>}
              </span>
              </div>
              {open === r.id && <ProfileEditor r={r} api={api} canEdit={canEdit} thumb={r.wsib_path ? thumbs[r.wsib_path] : undefined} jobs={jobs} />}
            </div>
          );
        })}
        {loaded && !shown.length && <div className="card text-sm text-muted">{list.length ? 'No installers match.' : 'No installers yet. Add each installer once with their HST #, WSIB # and WSIB certificate; then pick them on each job.'}</div>}
      </>}
    </div>
  );
}

function ProfileEditor({ r, api, canEdit, thumb, jobs }: { r: InstallerProfile; api: ProfilesApi; canEdit: boolean; thumb?: string; jobs: JobLink[] }) {
  const field = (label: string, key: 'name' | 'company' | 'phone' | 'email' | 'address' | 'expertise' | 'hst_no' | 'wsib_no' | 'note', cls = '', ph?: string) => (
    <label className={`text-sm text-ink2 flex flex-col gap-1 ${cls}`}>{label}<TextInput value={r[key]} placeholder={ph} disabled={!canEdit} onChange={v => api.patch(r.id, { [key]: key === 'name' ? v : v || null })} /></label>
  );
  const isImg = (r.wsib_mime || '').startsWith('image/');
  return (
    <div className="border-t p-3 space-y-3">
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {field('Name', 'name', '', 'Installer name')}
        {field('Company', 'company')}
        {field('Phone', 'phone')}
        {field('Email', 'email')}
        {field('Address', 'address', 'lg:col-span-2')}
        {field('Expertise', 'expertise', 'lg:col-span-2', 'e.g. ACM panels, siding, flashing, windows')}
        {field('HST #', 'hst_no', '', 'leave empty if they don’t charge HST')}
        {field('WSIB #', 'wsib_no', '', 'account or clearance #')}
        <label className="text-sm text-ink2 flex flex-col gap-1">WSIB certificate expires
          <input type="date" className="input" disabled={!canEdit} value={r.wsib_expiry || ''} onChange={e => api.patch(r.id, { wsib_expiry: e.target.value || null })} /></label>
        <div className="text-sm text-ink2 flex flex-col gap-1">WSIB certificate
          <span className="flex flex-wrap items-center gap-2">
            {r.wsib_path && (isImg && thumb
              ? <button className="h-10 w-14 overflow-hidden rounded border border-line" title={r.wsib_name || ''} onClick={() => api.viewCert(r)}><img src={thumb} alt="WSIB certificate" className="h-full w-full object-cover" /></button>
              : <button className="text-accent underline text-xs" onClick={() => api.viewCert(r)}>📄 {r.wsib_name || 'Certificate'}</button>)}
            {canEdit && <label className="btn-sm cursor-pointer whitespace-nowrap" title="Upload the valid WSIB clearance certificate (photo or PDF). It replaces the one on file.">{r.wsib_path ? 'Replace' : '+ Upload'}
              <input type="file" accept="image/*,application/pdf" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) api.uploadCert(r, f); e.target.value = ''; }} /></label>}
            {canEdit && r.wsib_path && <button className="btn-sm text-bad" onClick={() => confirm('Delete the WSIB certificate on file?') && api.removeCert(r)}>Delete</button>}
          </span></div>
        {field('Note', 'note', 'lg:col-span-4')}
      </div>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <WsibBadge expiry={r.wsib_expiry} hasCert={!!r.wsib_path} />
        {jobs.length > 0 && <span className="text-ink2">Jobs: {jobs.map((j, i) => <span key={j.job_id}>{i > 0 && ', '}<Link className="text-accent underline" href={`/jobs/${j.job_id}`}>{j.jobs?.ref || j.jobs?.name || 'job'}</Link></span>)}</span>}
        {canEdit && <span className="ml-auto flex gap-2">
          <button className="btn-sm" onClick={() => api.patch(r.id, { active: !r.active })}>{r.active ? 'Mark inactive' : 'Mark active'}</button>
          <button className="btn-sm text-bad" onClick={() => confirm(`Delete ${r.name || 'this installer'} from the list? Jobs keep the details already copied to them.`) && api.remove(r)}>Delete</button>
        </span>}
      </div>
      <p className="text-xs text-muted">The WSIB warning shows on this list and on every job this installer is on: red once the certificate has expired, amber within 30 days of expiry. Changes here (e.g. a new HST #) are copied to a job when you pick or refresh the installer there.</p>
    </div>
  );
}
