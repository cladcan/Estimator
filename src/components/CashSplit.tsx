'use client';
// How an agreement is paid: all with HST, all in cash (no HST), or part cash and part with HST.
import { useState } from 'react';
import NumInput from '@/components/NumInput';

export type SplitMode = 'hst' | 'cash' | 'mix';
/** The mode an agreement is in, from its all-cash flag and its cash part. */
export const splitMode = (all: boolean | null | undefined, cash: number | null | undefined, pct?: number | null): SplitMode => (all ? 'cash' : Number(cash) > 0 || Number(pct) > 0 ? 'mix' : 'hst');

const MODES: { id: SplitMode; label: string; title: string }[] = [
  { id: 'hst', label: 'All with HST', title: 'Everything is paid by cheque, e-transfer or card, with HST' },
  { id: 'cash', label: 'All cash', title: 'Everything is paid in cash, with no HST' },
  { id: 'mix', label: 'Part cash', title: 'Part is paid in cash (no HST) and the rest with HST' },
];

/**
 * Three buttons for the mode, and the cash amount when part is cash. onChange gets the new all-cash flag and cash part.
 * With withPct, the cash part can be typed as a percentage of base (the agreed amount) instead: onChange then also
 * gets pct (null when it is a dollar amount) and cash is worked out from it.
 */
export default function CashSplit({ all, cash, pct, base, withPct = false, disabled, onChange, cashLabel = 'Cash part (no HST)', compact = false }: {
  all: boolean | null | undefined; cash: number | null | undefined; pct?: number | null; base?: number | null; withPct?: boolean;
  disabled?: boolean; cashLabel?: string; compact?: boolean;
  onChange: (p: { all: boolean; cash: number | null; pct?: number | null }) => void;
}) {
  // "Part cash" picked but no cash amount typed yet: show the box until one is typed or another mode is picked.
  const [mixing, setMixing] = useState(false);
  const [unitPick, setUnit] = useState<'$' | '%' | null>(null);
  const unit = withPct ? unitPick ?? (pct != null ? '%' : '$') : '$';
  const saved = splitMode(all, cash, withPct ? pct : null);
  const mode = saved === 'hst' && mixing ? 'mix' : saved;
  const b = Number(base) || 0;
  const ofPct = (p: number | null) => (p == null ? null : Math.round(b * p) / 100);
  const pick = (m: SplitMode) => {
    setMixing(m === 'mix');
    if (m === mode) return;
    if (m === 'hst') onChange({ all: false, cash: null, pct: null });
    else if (m === 'cash') onChange({ all: true, cash: null, pct: null });
    else onChange({ all: false, cash: null, pct: null });
  };
  const switchUnit = (u: '$' | '%') => {
    if (u === unit) return;
    setUnit(u);
    if (u === '%') { const c = Number(cash) || 0; onChange({ all: false, cash: cash ?? null, pct: c > 0 && b > 0 ? Math.round(c / b * 10000) / 100 : null }); }
    else onChange({ all: false, cash: pct != null ? ofPct(pct) : cash ?? null, pct: null });
  };
  return (
    <span className={`inline-flex flex-wrap items-center gap-2 ${compact ? '' : 'text-sm'}`}>
      <span className="seg-group" role="group" aria-label="How it is paid">
        {MODES.map(m => <button key={m.id} type="button" title={m.title} disabled={disabled} className={`seg seg-sm ${mode === m.id ? 'seg-on' : ''}`} onClick={() => pick(m.id)}>{compact ? m.label.replace('All with HST', 'HST').replace('All cash', 'Cash').replace('Part cash', 'Mix') : m.label}</button>)}
      </span>
      {mode === 'mix' && <label className="inline-flex items-center gap-1 text-xs text-muted [&_input]:text-ink">{cashLabel}
        {unit === '%'
          ? <><NumInput className="w-16" value={pct ?? null} disabled={disabled} placeholder="30" onChange={v => onChange({ all: false, cash: ofPct(v), pct: v })} />%</>
          : <NumInput className={compact ? 'w-24' : 'w-28'} value={cash ?? null} disabled={disabled} placeholder="0.00" onChange={v => onChange({ all: false, cash: v, pct: null })} />}
        {withPct && <span className="seg-group" role="group" aria-label="Cash part as dollars or percent">
          {(['$', '%'] as const).map(u => <button key={u} type="button" disabled={disabled} title={u === '%' ? 'Type the cash part as a percentage of the agreed amount' : 'Type the cash part as a dollar amount'} className={`seg seg-sm ${unit === u ? 'seg-on' : ''}`} onClick={() => switchUnit(u)}>{u}</button>)}
        </span>}</label>}
    </span>
  );
}
