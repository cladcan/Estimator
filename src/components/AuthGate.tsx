'use client';
import { createContext, useContext, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { supabase, initialHash } from '@/lib/supabase';
import { Briefcase, BookOpen, Layers, LogOut, Menu, Palette, Settings as SettingsIcon, X } from 'lucide-react';
import { ThemeToggle } from '@/components/ui';
import { DEFAULT_SETTINGS, AREAS, type Access, type Area, type Level, type Role, type Settings } from '@/lib/types';

type Ctx = { email: string; role: Role; access: Access; can: (area: Area, level: Exclude<Level, 'none'>) => boolean; isOwner: boolean; settings: Settings; reloadSettings: () => Promise<void> };
const AppCtx = createContext<Ctx | null>(null);
export const useApp = () => useContext(AppCtx)!;
const DOMAIN = process.env.NEXT_PUBLIC_USERNAME_DOMAIN || 'hub.cladcan.ca';
export const toEmail = (u: string) => (u.includes('@') ? u.trim() : `${u.trim().toLowerCase()}@${DOMAIN}`);
export const toUser = (e: string) => (e.endsWith('@' + DOMAIN) ? e.split('@')[0] : e);

// Invite and reset links land here with tokens (or an error) in the URL hash.
const hashParams = new URLSearchParams(initialHash.replace(/^#/, ''));
const linkType = hashParams.get('type'); // 'invite' | 'recovery' | 'magiclink' | 'signup'
const linkError = hashParams.get('error_description');

const areaOf = (path: string): Area | 'settings' => path.startsWith('/catalogue') ? 'catalogue' : path.startsWith('/library') ? 'library' : path.startsWith('/settings') ? 'settings' : 'jobs';
const PAGES: Record<Area, string> = { jobs: '/', catalogue: '/catalogue', library: '/library' };
const ICONS: Record<Area, typeof Briefcase> = { jobs: Briefcase, catalogue: BookOpen, library: Layers };

function Brand() {
  return <><span className="w-7 h-7 rounded-md bg-primary text-primary-foreground inline-flex items-center justify-center brand font-semibold text-sm" aria-hidden>CC</span>
    <span className="brand font-semibold text-lg leading-none tracking-wide">CladCan <span className="text-muted-foreground font-medium">Estimating</span></span></>;
}
function AuthCard({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-5 p-4">
      <div className="flex items-center gap-2"><Brand /></div>
      <div className="card w-full max-w-sm p-6">{children}</div>
    </div>
  );
}

function SetPassword({ email, fresh, onDone }: { email: string; fresh: boolean; onDone: () => void }) {
  const [pw, setPw] = useState(''); const [pw2, setPw2] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  return (
    <AuthCard>
      <form className="space-y-3" onSubmit={async e => {
        e.preventDefault(); setErr('');
        if (pw.length < 8) return setErr('Use at least 8 characters.');
        if (pw !== pw2) return setErr('The two passwords don\'t match.');
        setBusy(true); const { error } = await supabase.auth.updateUser({ password: pw }); setBusy(false);
        if (error) setErr(error.message); else onDone();
      }}>
        <h1 className="page-title">{fresh ? 'Welcome to the Estimating Hub' : 'Choose a new password'}</h1>
        <p className="text-sm text-muted-foreground">{fresh ? 'Choose a password for ' : 'Signed in as '}<b>{toUser(email)}</b>. You&apos;ll sign in with {email.endsWith('@' + DOMAIN) ? 'that username' : 'this email'} and the password from now on.</p>
        <input className="input" type="password" placeholder="New password" autoComplete="new-password" value={pw} onChange={e => setPw(e.target.value)} required />
        <input className="input" type="password" placeholder="Type it again" autoComplete="new-password" value={pw2} onChange={e => setPw2(e.target.value)} required />
        {err && <p className="text-sm text-bad" role="alert">{err}</p>}
        <button className="btn-primary w-full" disabled={busy}>{busy ? 'Saving…' : 'Save password'}</button>
      </form>
    </AuthCard>
  );
}

export default function AuthGate({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [role, setRole] = useState<Role | null | undefined>(undefined);
  const [access, setAccess] = useState<Access | null>(null);
  const [needPassword, setNeedPassword] = useState(linkType === 'invite' || linkType === 'recovery');
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [menu, setMenu] = useState(false);
  useEffect(() => setMenu(false), [pathname]);
  const [user, setUser] = useState(''); const [pw, setPw] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);

  const reloadSettings = async () => { const { data } = await supabase.from('settings').select('*').eq('id', 1).maybeSingle(); if (data) setSettings({ ...DEFAULT_SETTINGS, ...data }); };
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((e, s) => { setSession(s); if (e === 'PASSWORD_RECOVERY') setNeedPassword(true); });
    (async () => {
      // The browser client only reads PKCE links, so take invite/reset tokens from the hash ourselves.
      const at = hashParams.get('access_token'), rt = hashParams.get('refresh_token');
      if (at && rt) {
        await supabase.auth.setSession({ access_token: at, refresh_token: rt });
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
      } else if (linkError) window.history.replaceState(null, '', window.location.pathname + window.location.search);
      const { data: g } = await supabase.auth.getSession(); setSession(g.session);
    })();
    return () => data.subscription.unsubscribe();
  }, []);
  useEffect(() => {
    if (!session) { setRole(session === null ? null : undefined); return; }
    Promise.all([supabase.rpc('my_role'), supabase.rpc('my_access_all')]).then(([r, a]) => {
      const rl = (r.data as Role) || null;
      // Before add-team-access.sql is run, my_access_all doesn't exist: fall back to the role.
      const fb: Access = { jobs: rl === 'viewer' ? 'view' : 'edit', catalogue: rl === 'viewer' ? 'view' : 'edit', library: rl === 'viewer' ? 'view' : 'edit' };
      setAccess(a.error || !a.data ? fb : (a.data as Access)); setRole(rl);
    });
    reloadSettings();
  }, [session]);

  if (session === undefined || (session && role === undefined)) return <div className="min-h-screen flex items-center justify-center text-muted-foreground text-sm" role="status">Loading…</div>;
  if (!session) return (
    <AuthCard>
      <form className="space-y-3" onSubmit={async e => {
        e.preventDefault(); setErr(''); setBusy(true);
        const r = await supabase.auth.signInWithPassword({ email: toEmail(user), password: pw });
        setBusy(false); if (r.error) setErr(r.error.message === 'Invalid login credentials' ? 'Wrong username or password.' : r.error.message);
      }}>
        <h1 className="page-title">Sign in</h1>
        <label className="block text-sm font-medium space-y-1"><span>Username</span><input className="input" autoComplete="username" autoCapitalize="none" value={user} onChange={e => setUser(e.target.value)} required autoFocus /></label>
        <label className="block text-sm font-medium space-y-1"><span>Password</span><input className="input" type="password" autoComplete="current-password" value={pw} onChange={e => setPw(e.target.value)} required /></label>
        {err && <p className="text-sm text-bad" role="alert">{err}</p>}
        <button className="btn-primary w-full" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        {linkError && <p className="text-sm text-warn">That link didn&apos;t work ({linkError.toLowerCase()}). Ask your admin for a new one.</p>}
        <p className="text-xs text-muted-foreground">Accounts are set up by the admin. Forgot your password? Ask the admin for a reset link.</p>
      </form>
    </AuthCard>
  );
  const email = session.user.email || '';
  if (needPassword) return <SetPassword email={email} fresh={linkType === 'invite'} onDone={() => setNeedPassword(false)} />;
  if (!role) return (
    <AuthCard><div className="space-y-3">
      <h1 className="page-title">No access yet</h1><p className="text-sm text-muted-foreground">Signed in as {toUser(email)}. Ask the owner to add you.</p>
      <button className="btn" onClick={() => supabase.auth.signOut()}>Sign out</button></div></AuthCard>
  );
  const acc = access!;
  const can = (a: Area, lvl: 'view' | 'edit') => acc[a] === 'edit' || (lvl === 'view' && acc[a] === 'view');
  const ctx: Ctx = { email, role, access: acc, can, isOwner: role === 'owner', settings, reloadSettings };
  const area = areaOf(pathname || '/');
  const allowed = area === 'settings' ? role === 'owner' : can(area, 'view');
  const firstOpen = AREAS.find(a => can(a.id, 'view'));
  const nav = [
    ...AREAS.filter(a => can(a.id, 'view')).map(a => ({ href: PAGES[a.id], label: a.label, icon: ICONS[a.id], on: area === a.id && pathname !== '/design-guide' })),
    ...(role === 'owner' ? [{ href: '/settings', label: 'Settings', icon: SettingsIcon, on: area === 'settings' }] : []),
    ...(role === 'owner' ? [{ href: '/design-guide', label: 'Design guide', icon: Palette, on: pathname === '/design-guide' }] : []),
  ];
  const navList = (onNav?: () => void) => (
    <nav className="space-y-0.5" aria-label="Main">
      {nav.map(n => <Link key={n.href} href={n.href} onClick={onNav} aria-current={n.on ? 'page' : undefined}
        className={`flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm font-medium transition-colors ${n.on ? 'bg-muted text-foreground' : 'text-secondary-foreground hover:bg-hover hover:text-foreground'}`}>
        <n.icon size={16} aria-hidden />{n.label}</Link>)}
    </nav>
  );
  const userBox = (
    <div className="space-y-2">
      <div className="flex items-center gap-2 text-sm min-w-0">
        <span className="w-7 h-7 shrink-0 rounded-full bg-muted text-secondary-foreground inline-flex items-center justify-center text-xs font-semibold uppercase" aria-hidden>{toUser(email).slice(0, 2)}</span>
        <span className="truncate">{toUser(email)}</span>{role === 'owner' && <span className="pill pill-neutral ml-auto">admin</span>}
      </div>
      <div className="flex items-center gap-2"><ThemeToggle compact /><button onClick={() => supabase.auth.signOut()} className="btn-ghost text-xs ml-auto px-2 py-1"><LogOut size={14} aria-hidden />Sign out</button></div>
    </div>
  );
  return (
    <AppCtx.Provider value={ctx}>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[60] btn">Skip to content</a>
      <div className="min-h-screen lg:flex">
        {/* Sidebar (desktop) */}
        <aside className="hidden lg:flex print:hidden w-56 shrink-0 flex-col gap-4 border-r bg-card px-3 py-4 sticky top-0 h-screen">
          <Link href="/" className="flex items-center gap-2 px-1.5"><Brand /></Link>
          {navList()}
          <div className="mt-auto pt-3 border-t">{userBox}</div>
        </aside>
        {/* Top bar (phones, tablets) */}
        <header className="lg:hidden print:hidden sticky top-0 z-40 border-b bg-card/95 backdrop-blur">
          <div className="h-12 px-3 flex items-center gap-2">
            <button className="btn-icon" aria-label={menu ? 'Close menu' : 'Open menu'} aria-expanded={menu} onClick={() => setMenu(!menu)}>{menu ? <X size={18} /> : <Menu size={18} />}</button>
            <Link href="/" className="flex items-center gap-2"><Brand /></Link>
            <span className="ml-auto text-xs text-muted-foreground truncate">{toUser(email)}</span>
          </div>
          {menu && <div className="border-t px-3 py-3 space-y-3 bg-card">{navList(() => setMenu(false))}<div className="pt-3 border-t">{userBox}</div></div>}
        </header>
        <main id="main" className="flex-1 min-w-0 max-w-[1440px] mx-auto w-full px-3 py-4 sm:px-5 lg:px-6 lg:py-5">{allowed ? children : (
          <div className="card space-y-2 max-w-lg"><h1 className="page-title">You don&apos;t have access to this page</h1>
            <p className="text-sm text-muted-foreground">Ask the admin if you need it.</p>
            {firstOpen && <Link className="btn" href={PAGES[firstOpen.id]}>Go to {firstOpen.label}</Link>}</div>)}</main>
      </div>
    </AppCtx.Provider>
  );
}
