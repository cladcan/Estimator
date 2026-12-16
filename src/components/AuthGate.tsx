'use client';
import { createContext, Fragment, useContext, useEffect, useState } from 'react';
import { createClient, type Session } from '@supabase/supabase-js';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { supabase, initialHash } from '@/lib/supabase';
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

// Reset emails use the implicit flow so the link works on any device or browser, not only the one that asked:
// the link lands with the tokens and type=recovery in the hash, which the code above already handles.
const resetClient = () => createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL || 'http://localhost:54321',
  (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) || 'missing-key',
  { auth: { flowType: 'implicit', persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }
);

function ForgotPassword({ initial, onBack }: { initial: string; onBack: () => void }) {
  const [who, setWho] = useState(initial); const [err, setErr] = useState(''); const [sent, setSent] = useState(''); const [busy, setBusy] = useState(false);
  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <form className="dialog p-6 w-full max-w-sm space-y-3" onSubmit={async e => {
        e.preventDefault(); setErr(''); setSent('');
        const email = toEmail(who);
        if (email.endsWith('@' + DOMAIN)) return setErr('Username logins have no inbox to send a link to. Ask your admin for a password link (Settings → People and access).');
        setBusy(true);
        const { error } = await resetClient().auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/` });
        setBusy(false);
        if (error) setErr(/rate|limit|seconds/i.test(error.message) ? 'Too many reset emails just now. Wait a few minutes and try again, or ask your admin for a password link.' : error.message);
        else setSent(email);
      }}>
        <h1 className="text-2xl font-semibold">Reset your password</h1>
        {sent ? <p className="text-sm text-ink2">If <b>{sent}</b> has an account, an email with a reset link is on its way. Open it to choose a new password. It can take a few minutes; check spam too.</p> : <>
          <p className="text-sm text-ink2">Enter the email you sign in with and we&apos;ll email you a link to choose a new password.</p>
          <input className="input" type="email" placeholder="Email" autoComplete="email" value={who} onChange={e => setWho(e.target.value)} required />
          {err && <p className="text-sm text-bad">{err}</p>}
          <button className="btn-primary w-full" disabled={busy}>{busy ? 'Sending…' : 'Email me a reset link'}</button>
        </>}
        <button type="button" className="text-sm underline" onClick={onBack}>Back to sign in</button>
      </form>
    </div>
  );
}

const areaOf = (path: string): Area | 'settings' => path.startsWith('/catalogue') ? 'catalogue' : path.startsWith('/library') ? 'library' : path.startsWith('/settings') ? 'settings' : 'jobs';
const PAGES: Record<Area, string> = { jobs: '/', catalogue: '/catalogue', library: '/library' };

function SetPassword({ email, fresh, onDone }: { email: string; fresh: boolean; onDone: () => void }) {
  const [pw, setPw] = useState(''); const [pw2, setPw2] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false);
  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <form className="dialog p-6 w-full max-w-sm space-y-3" onSubmit={async e => {
        e.preventDefault(); setErr('');
        if (pw.length < 8) return setErr('Use at least 8 characters.');
        if (pw !== pw2) return setErr('The two passwords don\'t match.');
        setBusy(true); const { error } = await supabase.auth.updateUser({ password: pw }); setBusy(false);
        if (error) setErr(error.message); else onDone();
      }}>
        <h1 className="text-2xl font-semibold">{fresh ? 'Welcome to the Estimating Hub' : 'Choose a new password'}</h1>
        <p className="text-sm text-ink2">{fresh ? 'Choose a password for ' : 'Signed in as '}<b>{toUser(email)}</b>. You&apos;ll sign in with {email.endsWith('@' + DOMAIN) ? 'that username' : 'this email'} and the password from now on.</p>
        <input className="input" type="password" placeholder="New password" autoComplete="new-password" value={pw} onChange={e => setPw(e.target.value)} required />
        <input className="input" type="password" placeholder="Type it again" autoComplete="new-password" value={pw2} onChange={e => setPw2(e.target.value)} required />
        {err && <p className="text-sm text-bad">{err}</p>}
        <button className="btn-primary w-full" disabled={busy}>{busy ? 'Saving…' : 'Save password'}</button>
      </form>
    </div>
  );
}

export default function AuthGate({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [role, setRole] = useState<Role | null | undefined>(undefined);
  const [access, setAccess] = useState<Access | null>(null);
  const [needPassword, setNeedPassword] = useState(linkType === 'invite' || linkType === 'recovery');
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [forgot, setForgot] = useState(false);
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

  if (session === undefined || (session && role === undefined)) return <div className="p-8 text-muted">Loading…</div>;
  if (!session && forgot) return <ForgotPassword initial={user.includes('@') ? user : ''} onBack={() => setForgot(false)} />;
  if (!session) return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <form className="dialog p-6 w-full max-w-sm space-y-3" onSubmit={async e => {
        e.preventDefault(); setErr(''); setBusy(true);
        const r = await supabase.auth.signInWithPassword({ email: toEmail(user), password: pw });
        setBusy(false); if (r.error) setErr(r.error.message === 'Invalid login credentials' ? 'Wrong username or password.' : r.error.message);
      }}>
        <div><h1 className="text-2xl font-semibold">CladCan <span className="text-muted font-medium">Estimating Hub</span></h1><p className="text-sm text-muted">Sign in to continue.</p></div>
        <input className="input" placeholder="Username" autoComplete="username" value={user} onChange={e => setUser(e.target.value)} required />
        <input className="input" type="password" placeholder="Password" autoComplete="current-password" value={pw} onChange={e => setPw(e.target.value)} required />
        {err && <p className="text-sm text-bad">{err}</p>}
        <button className="btn-primary w-full" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
        {linkError && <p className="text-sm text-warn">That link didn&apos;t work ({linkError.toLowerCase()}). Ask your admin for a new one.</p>}
        <button type="button" className="text-sm text-accent hover:underline" onClick={() => { setErr(''); setForgot(true); }}>Forgot password?</button>
        <p className="text-xs text-muted">Accounts are set up by the admin. Signing in with a username? Ask the admin for a password link.</p>
      </form>
    </div>
  );
  const email = session.user.email || '';
  if (needPassword) return <SetPassword email={email} fresh={linkType === 'invite'} onDone={() => setNeedPassword(false)} />;
  if (!role) return (
    <div className="min-h-screen flex items-center justify-center p-4"><div className="card text-center space-y-3">
      <h1 className="font-semibold">No access yet</h1><p className="text-sm text-ink2">Signed in as {toUser(email)}. Ask the owner to add you.</p>
      <button className="btn" onClick={() => supabase.auth.signOut()}>Sign out</button></div></div>
  );
  const acc = access!;
  const can = (a: Area, lvl: 'view' | 'edit') => acc[a] === 'edit' || (lvl === 'view' && acc[a] === 'view');
  const ctx: Ctx = { email, role, access: acc, can, isOwner: role === 'owner', settings, reloadSettings };
  const area = areaOf(pathname || '/');
  const isReport = (pathname || '').startsWith('/report');
  const allowed = area === 'settings' ? role === 'owner' : can(area, 'view');
  const firstOpen = AREAS.find(a => can(a.id, 'view'));
  return (
    <AppCtx.Provider value={ctx}>
      <div className="min-h-screen">
        <header className="app-nav sticky top-0 z-30 border-b backdrop-blur print:hidden">
          <div className="max-w-[1400px] mx-auto px-4 h-12 flex items-center gap-1 text-sm overflow-x-auto whitespace-nowrap">
            <Link href="/" className="brand display font-semibold text-lg mr-2 sm:mr-4 tracking-tight whitespace-nowrap shrink-0">CladCan<span className="font-medium hidden md:inline"> Estimating Hub</span></Link>
            {AREAS.filter(a => can(a.id, 'view')).map(a => <Fragment key={a.id}><Link href={PAGES[a.id]} className="nav-link" aria-current={area === a.id && !isReport && !/^\/(installers|transactions)/.test(pathname || '') ? 'page' : undefined}>{a.label}</Link>
              {a.id === 'jobs' && <><Link href="/report" className="nav-link" aria-current={isReport ? 'page' : undefined}>Report</Link>
                <Link href="/transactions" className="nav-link" aria-current={pathname?.startsWith('/transactions') ? 'page' : undefined}>Transactions</Link>
                <Link href="/installers" className="nav-link" aria-current={pathname?.startsWith('/installers') ? 'page' : undefined}>Installers</Link></>}</Fragment>)}
            {role === 'owner' && <Link href="/settings" className="nav-link" aria-current={area === 'settings' ? 'page' : undefined}>Settings</Link>}
            <span className="who ml-auto mr-2 hidden sm:inline">{toUser(email)}{role === 'owner' ? ' · admin' : ''}</span>
            <button onClick={() => supabase.auth.signOut()} className="nav-link">Sign out</button>
          </div>
        </header>
        <main className="max-w-[1400px] mx-auto p-4">{allowed ? children : (
          <div className="card space-y-2"><h1 className="font-semibold">You don&apos;t have access to this page</h1>
            <p className="text-sm text-ink2">Ask the admin if you need it.</p>
            {firstOpen && <Link className="btn inline-block" href={PAGES[firstOpen.id]}>Go to {firstOpen.label}</Link>}</div>)}</main>
      </div>
    </AppCtx.Provider>
  );
}
