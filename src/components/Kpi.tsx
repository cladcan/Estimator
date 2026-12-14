import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

export type Hue = 'blue' | 'green' | 'amber' | 'violet' | 'teal' | 'rose';

/** A headline figure with a coloured icon chip. Used on the Jobs home and the job page. */
export default function Kpi({ icon: Icon, label, value, sub, tone, hue = 'blue', children }: {
  icon: LucideIcon; label: string; value: ReactNode; sub?: ReactNode; tone?: 'ok' | 'bad'; hue?: Hue; children?: ReactNode;
}) {
  return (
    <div className="kpi">
      <div className="flex items-center gap-2.5">
        <span className={`kpi-icon hue-${hue}`} aria-hidden="true"><Icon size={16} strokeWidth={2.2} /></span>
        <span className="kpi-label">{label}</span>
      </div>
      <div className={`kpi-value ${tone === 'bad' ? 'text-bad' : tone === 'ok' ? 'text-ok' : ''}`}>{value}</div>
      {sub && <div className="kpi-sub">{sub}</div>}
      {children}
    </div>
  );
}
