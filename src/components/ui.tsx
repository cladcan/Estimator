'use client';
// Shared building blocks: one look for status, money metrics, budget bars, dialogs and panels.
// Every one is shown on /design-guide; add new ones there too.
import { useEffect, useRef, useState } from 'react';
import { ChevronRight, Moon, Sun, Monitor, X } from 'lucide-react';

export const cn = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

// ───── Status ─────
export type Tone = 'ok' | 'warn' | 'bad' | 'info' | 'violet' | 'orange' | 'neutral';
/** Every status the app shows, mapped to one colour so the same word always looks the same. */
export const STATUS: Record<string, { label: string; tone: Tone }> = {
  estimate: { label: 'Estimate', tone: 'warn' },
  project: { label: 'Project', tone: 'ok' },
  running: { label: 'Running', tone: 'ok' },
  closed: { label: 'Closed', tone: 'neutral' },
  over: { label: 'Over budget', tone: 'bad' },
  not_in_budget: { label: 'Not in budget', tone: 'orange' },
  change_order: { label: 'Change order', tone: 'info' },
  removed: { label: 'Removed', tone: 'neutral' },
  stale: { label: 'Untouched 30+ days', tone: 'warn' },
};
export function Badge({ tone = 'neutral', children, title, dot }: { tone?: Tone; children: React.ReactNode; title?: string; dot?: boolean }) {
  return <span className={`pill pill-${tone}`} title={title}>{dot && <span className="w-1.5 h-1.5 rounded-full bg-current" aria-hidden />}{children}</span>;
}
export function StatusBadge({ status, children }: { status: keyof typeof STATUS; children?: React.ReactNode }) {
  const s = STATUS[status];
  return <Badge tone={s.tone} dot>{children ?? s.label}</Badge>;
}

// ───── Money metrics ─────
export const toneText: Record<string, string> = { ok: 'text-ok', bad: 'text-bad', warn: 'text-warn', info: 'text-info', primary: 'text-link' };
export function MetricCard({ label, value, sub, tone, children, className, compact, flat }: {
  label: string; value: React.ReactNode; sub?: React.ReactNode; tone?: 'ok' | 'bad' | 'warn' | 'info' | 'primary'; children?: React.ReactNode; className?: string; compact?: boolean;
  /** Inside a .stat-grid: no box of its own. */ flat?: boolean;
}) {
  return (
    <div className={cn(compact ? 'p-4' : flat ? 'p-5' : 'tile', 'min-w-0', className)}>
      <div className={compact ? 'text-xs font-medium text-muted-foreground' : 'label'}>{label}</div>
      <div className={cn('num font-semibold tracking-tight truncate mt-1', compact ? 'text-xl' : 'text-2xl', tone && toneText[tone])}>{value}</div>
      {sub && <div className="text-xs text-muted-foreground leading-snug mt-1">{sub}</div>}
      {children}
    </div>
  );
}

/** Budget used. Green until 90%, amber from 90%, red over 100% (the app's long-standing thresholds). */
export function ProgressBar({ pct, size = 'md', showPct, label }: { pct: number; size?: 'sm' | 'md'; showPct?: boolean; label?: string }) {
  const p = Number.isFinite(pct) ? pct : 0;
  const color = p > 100 ? 'bg-bad' : p >= 90 ? 'bg-warn' : 'bg-ok';
  const bar = (
    <div className={cn('w-full bg-muted rounded-full overflow-hidden', size === 'sm' ? 'h-1.5' : 'h-2')} role="progressbar" aria-valuenow={Math.round(p)} aria-valuemin={0} aria-valuemax={100} aria-label={label || 'Budget used'}>
      <div className={cn('h-full rounded-full transition-[width]', color)} style={{ width: `${Math.min(100, Math.max(0, p))}%` }} />
    </div>
  );
  if (!showPct) return bar;
  return <div className="flex items-center gap-2">{bar}<span className={cn('num text-xs w-10 text-right', p > 100 ? 'text-bad font-medium' : 'text-muted-foreground')}>{p.toFixed(0)}%</span></div>;
}

// ───── Panels ─────
/** A collapsible panel heading. */
export function PanelHead({ title, open, onToggle, right, count }: { title: string; open: boolean; onToggle: () => void; right?: React.ReactNode; count?: number }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <button className="label inline-flex items-center gap-1 -ml-1 px-1 rounded hover:text-foreground" aria-expanded={open} onClick={onToggle}>
        <ChevronRight size={14} className={cn('transition-transform', open && 'rotate-90')} aria-hidden />{title}{count !== undefined && <span className="text-muted-foreground font-medium">({count})</span>}
      </button>
      {right}
    </div>
  );
}

// ───── Dialog ─────
/** Modal dialog: closes on Esc or a click outside, keeps focus inside, gives focus back when closed. */
export function Dialog({ title, onClose, children, size = 'md', tone, as = 'div', onSubmit }: {
  title: React.ReactNode; onClose: () => void; children: React.ReactNode; size?: 'md' | 'lg'; tone?: 'danger'; as?: 'div' | 'form'; onSubmit?: () => void;
}) {
  const ref = useRef<HTMLDivElement & HTMLFormElement>(null);
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const el = ref.current;
    if (el && !el.contains(document.activeElement)) (el.querySelector<HTMLElement>('[autofocus], input:not([type=hidden]), select, textarea, button') || el).focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); close.current(); }
      if (e.key === 'Tab' && el) {
        const f = [...el.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')];
        if (!f.length) return;
        const first = f[0], last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener('keydown', key);
    const overflow = document.body.style.overflow; document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', key); document.body.style.overflow = overflow; prev?.focus?.(); };
  }, []);
  const Tag = as;
  return (
    <div className="fixed inset-0 bg-black/45 backdrop-blur-[1px] flex items-start justify-center p-4 z-50 overflow-y-auto" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <Tag ref={ref} role="dialog" aria-modal="true" tabIndex={-1} className={cn('dialog mt-[8vh] outline-none', size === 'lg' ? 'max-w-2xl' : 'max-w-md')}
        onSubmit={as === 'form' ? (e: React.FormEvent) => { e.preventDefault(); onSubmit?.(); } : undefined}>
        <div className="flex items-start gap-3">
          <h2 className={cn('text-lg font-semibold mr-auto', tone === 'danger' && 'text-bad')}>{title}</h2>
          <button type="button" className="btn-icon -mr-2 -mt-1" aria-label="Close" onClick={onClose}><X size={16} /></button>
        </div>
        {children}
      </Tag>
    </div>
  );
}

// ───── Theme ─────
type Theme = 'light' | 'dark' | 'system';
export const applyTheme = (t: Theme) => {
  const dark = t === 'dark' || (t === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', dark);
};
export function ThemeToggle({ compact }: { compact?: boolean }) {
  const [t, setT] = useState<Theme>('light');
  useEffect(() => { try { setT((localStorage.getItem('theme') as Theme) || 'light'); } catch {} }, []);
  useEffect(() => {
    if (t !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)'); const f = () => applyTheme('system');
    mq.addEventListener('change', f); return () => mq.removeEventListener('change', f);
  }, [t]);
  const set = (n: Theme) => { setT(n); try { localStorage.setItem('theme', n); } catch {} applyTheme(n); };
  const opts: [Theme, typeof Sun, string][] = [['light', Sun, 'Light'], ['dark', Moon, 'Dark'], ['system', Monitor, 'Match device']];
  return (
    <div className="inline-flex rounded-md border p-0.5 gap-0.5" role="radiogroup" aria-label="Colour theme">
      {opts.map(([k, I, l]) => (
        <button key={k} role="radio" aria-checked={t === k} title={l} aria-label={l} onClick={() => set(k)}
          className={cn('inline-flex items-center justify-center gap-1 rounded px-1.5 py-1 text-xs', t === k ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground')}>
          <I size={14} aria-hidden />{!compact && <span>{l === 'Match device' ? 'Auto' : l}</span>}
        </button>))}
    </div>
  );
}

/** Small keyboard-shortcut hook: ignores keys typed into fields. */
export function useHotkey(key: string, fn: () => void, enabled = true) {
  const f = useRef(fn);
  useEffect(() => { f.current = fn; });
  useEffect(() => {
    if (!enabled) return;
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.metaKey || e.ctrlKey || e.altKey || t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName)) return;
      if (document.querySelector('[role=dialog]')) return;
      if (e.key === key) { e.preventDefault(); f.current(); }
    };
    document.addEventListener('keydown', h); return () => document.removeEventListener('keydown', h);
  }, [key, enabled]);
}
