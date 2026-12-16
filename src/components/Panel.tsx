import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Hue } from '@/components/Kpi';

type Tone = 'ok' | 'bad' | 'warn';
const toneCls = (t?: Tone) => (t === 'bad' ? 'text-bad' : t === 'ok' ? 'text-ok' : t === 'warn' ? 'text-warn' : '');

/** A meter from 0 to 100%, coloured by how far along it is when `budget` is set (over 100% is red). */
export function Meter({ pct, budget, hue }: { pct: number; budget?: boolean; hue?: Hue }) {
  const p = Number.isFinite(pct) ? pct : 0;
  const cls = budget ? (p > 100 ? 'bg-bad-bar' : p >= 90 ? 'bg-warn-bar' : 'bg-info-bar') : `bar-${hue || 'blue'}`;
  return <div className="meter"><div className={cls} style={{ width: `${Math.max(0, Math.min(100, p))}%` }} /></div>;
}

/**
 * A dashboard panel: one headline figure, then a short list of supporting figures.
 * Each number appears once; the panel says what it is about so the tiles don't have to.
 */
export function Panel({ icon: Icon, hue, title, tag, label, value, sub, tone, meter, alert, children, className = '' }: {
  icon: LucideIcon; hue: Hue; title: string; tag?: string; label: string; value: ReactNode; sub?: ReactNode; tone?: Tone;
  meter?: ReactNode; alert?: ReactNode; children?: ReactNode; className?: string;
}) {
  return (
    <section className={`card panel ${className}`}>
      <header className="flex items-center gap-2.5">
        <span className={`kpi-icon hue-${hue}`} aria-hidden="true"><Icon size={16} strokeWidth={2.2} /></span>
        <h2 className="label mr-auto">{title}</h2>
        {tag && <span className="panel-tag">{tag}</span>}
      </header>
      <div className="mt-3">
        <div className="panel-label">{label}</div>
        <div className={`panel-value ${toneCls(tone)}`}>{value}</div>
        {sub && <div className="kpi-sub">{sub}</div>}
        {meter && <div className="mt-2">{meter}</div>}
        {alert && <div className="mt-2">{alert}</div>}
      </div>
      {children && <dl className="panel-stats">{children}</dl>}
    </section>
  );
}

/** One supporting figure in a panel: label and value on a line, an optional note under it. */
export function Stat({ label, value, note, tone, children }: { label: ReactNode; value: ReactNode; note?: ReactNode; tone?: Tone; children?: ReactNode }) {
  return (
    <div className="panel-stat">
      <div className="flex items-baseline justify-between gap-3">
        <dt className="text-sm text-ink2">{label}</dt>
        <dd className={`stat-value ${toneCls(tone)}`}>{value}</dd>
      </div>
      {note && <div className="kpi-sub">{note}</div>}
      {children && <div className="mt-1.5">{children}</div>}
    </div>
  );
}
