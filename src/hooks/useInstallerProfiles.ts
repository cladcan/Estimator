'use client';
// The installer directory: each installer once, with contact, HST #, WSIB # and the current WSIB certificate.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { newId } from '@/lib/calc';
import type { InstallerProfile } from '@/lib/types';
import { safeName, shrinkImage } from '@/hooks/useMoney';

const BUCKET = 'invoices';
const missing = (m: string) => /relation|does not exist|schema cache|column/i.test(m);
export const DIRECTORY_SETUP = 'The installer directory is not set up yet: run supabase/add-installer-directory.sql in Supabase.';

export function useInstallerProfiles() {
  const [list, setList] = useState<InstallerProfile[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [thumbs, setThumbs] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('installer_profiles').select('*').order('name');
    if (error) { if (missing(error.message)) setNeedsSetup(true); else setError(error.message); }
    else { setNeedsSetup(false); setList((data || []) as InstallerProfile[]); }
    setLoaded(true);
  }, []);
  useEffect(() => {
    load();
    let t: ReturnType<typeof setTimeout> | undefined;
    const ch = supabase.channel('installer_profiles').on('postgres_changes', { event: '*', schema: 'public', table: 'installer_profiles' }, () => { clearTimeout(t); t = setTimeout(load, 400); }).subscribe();
    return () => { clearTimeout(t); supabase.removeChannel(ch); };
  }, [load]);

  const write = useCallback(async (q: PromiseLike<{ error: { message: string } | null }>) => {
    const { error } = await q;
    if (error) { setError(missing(error.message) ? DIRECTORY_SETUP : error.message); await load(); } else setError('');
  }, [load]);

  const api = useMemo(() => ({
    add: async (p: Partial<InstallerProfile> = {}) => {
      const row: InstallerProfile = { id: newId('ipf'), name: '', company: null, phone: null, email: null, address: null, expertise: null, hst_no: null, wsib_no: null, wsib_expiry: null, wsib_path: null, wsib_name: null, wsib_mime: null, note: null, active: true, ...p };
      setList(x => [row, ...x]); await write(supabase.from('installer_profiles').insert(row)); return row;
    },
    patch: (id: string, p: Partial<InstallerProfile>) => { setList(x => x.map(r => r.id === id ? { ...r, ...p } : r)); return write(supabase.from('installer_profiles').update(p).eq('id', id)); },
    remove: async (r: InstallerProfile) => {
      if (r.wsib_path) await supabase.storage.from(BUCKET).remove([r.wsib_path]);
      setList(x => x.filter(y => y.id !== r.id)); return write(supabase.from('installer_profiles').delete().eq('id', r.id));
    },
    /** Keep a new WSIB certificate (photo or PDF) for an installer. It replaces the one on file. */
    uploadCert: async (r: InstallerProfile, raw: File) => {
      setBusy('Uploading the WSIB certificate…');
      const file = await shrinkImage(raw);
      const path = `installers/${r.id}/${newId('w')}-${safeName(file.name)}`;
      const up = await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type || undefined });
      if (up.error) { setBusy(''); setError(`Upload failed: ${up.error.message}`); return; }
      const old = r.wsib_path;
      setList(x => x.map(y => y.id === r.id ? { ...y, wsib_path: path, wsib_name: file.name, wsib_mime: file.type || null } : y));
      const { error } = await supabase.from('installer_profiles').update({ wsib_path: path, wsib_name: file.name, wsib_mime: file.type || null }).eq('id', r.id);
      setBusy('');
      if (error) { await supabase.storage.from(BUCKET).remove([path]); setError(`Upload failed: ${error.message}`); await load(); return; }
      if (old) await supabase.storage.from(BUCKET).remove([old]);
      setError('');
    },
    removeCert: async (r: InstallerProfile) => {
      if (r.wsib_path) await supabase.storage.from(BUCKET).remove([r.wsib_path]);
      setList(x => x.map(y => y.id === r.id ? { ...y, wsib_path: null, wsib_name: null, wsib_mime: null } : y));
      return write(supabase.from('installer_profiles').update({ wsib_path: null, wsib_name: null, wsib_mime: null }).eq('id', r.id));
    },
    viewCert: async (r: InstallerProfile) => {
      if (!r.wsib_path) return;
      const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(r.wsib_path, 300);
      if (error || !data) { setError(`Could not open the certificate: ${error?.message}`); return; }
      window.open(data.signedUrl, '_blank', 'noopener');
    },
    reload: load,
  }), [write, load]);

  // Thumbnails of certificate photos.
  useEffect(() => {
    const need = list.filter(r => r.wsib_path && (r.wsib_mime || '').startsWith('image/') && !thumbs[r.wsib_path]);
    if (!need.length) return;
    let live = true;
    supabase.storage.from(BUCKET).createSignedUrls(need.map(r => r.wsib_path!), 3600).then(({ data }) => {
      if (!live || !data) return;
      const add: Record<string, string> = {};
      data.forEach((d, i) => { if (d.signedUrl) add[need[i].wsib_path!] = d.signedUrl; });
      setThumbs(t => ({ ...t, ...add }));
    });
    return () => { live = false; };
  }, [list, thumbs]);

  return { list, loaded, needsSetup, error, busy, thumbs, api };
}
export type ProfilesApi = ReturnType<typeof useInstallerProfiles>['api'];
