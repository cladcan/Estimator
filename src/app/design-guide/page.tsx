'use client';
// The living design guide: every token, type style and shared component, in every state.
// When you add or change a shared component, show it here.
import { useState } from 'react';
import { Plus, Trash2, Pencil, Download } from 'lucide-react';
import { Badge, Dialog, MetricCard, PanelHead, ProgressBar, STATUS, StatusBadge, ThemeToggle, type Tone } from '@/components/ui';
import NumInput from '@/components/NumInput';

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="space-y-3"><h2 className="text-lg font-semibold border-b pb-1">{title}</h2>{children}</section>;
}
function Sub({ title, children }: { title: string; children: React.ReactNode }) {
  return <div className="space-y-2"><h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">{title}</h3>{children}</div>;
}

const COLORS: [string, string][] = [
  ['background', 'Page'], ['card', 'Cards and panels'], ['muted', 'Wells, tracks, tabs'], ['foreground', 'Main text'], ['muted-foreground', 'Labels, meta'],
  ['border', 'All borders'], ['primary', 'Main actions'], ['link', 'Links'], ['ring', 'Focus ring'],
  ['ok', 'Good: on budget, saved, profit'], ['warn', 'Watch: near budget, estimates'], ['bad', 'Problem: over budget, errors, delete'], ['info', 'Change orders'],
];

export default function DesignGuide() {
  const [open, setOpen] = useState(true); const [dlg, setDlg] = useState(false); const [n, setN] = useState<number | null>(1250);
  return (
    <div className="space-y-8 max-w-5xl">
      <div className="flex flex-wrap items-end gap-3">
        <div className="mr-auto"><h1 className="page-title">Design guide</h1>
          <p className="text-sm text-muted-foreground max-w-2xl">One look across the hub, after Paperclip&apos;s design system: dense but scannable, semantic colour tokens (never raw colours), one type scale, one status colour per meaning, small shadows, visible focus. Light by default, dark on request.</p></div>
        <ThemeToggle />
      </div>

      <Section title="Principles">
        <ul className="text-sm list-disc pl-5 space-y-1 text-secondary-foreground">
          <li><b>Numbers first.</b> Money is right-aligned with even-width figures; negatives and overruns are red with the word &quot;over&quot;, never colour alone.</li>
          <li><b>Same word, same colour.</b> Use <code>StatusBadge</code> for any stage or state.</li>
          <li><b>Edit in place.</b> Fields save on blur or Enter; the job bar shows Saving / Saved / Not saved.</li>
          <li><b>Built for site use.</b> Touch targets grow on phones; lists turn into cards under 768px.</li>
          <li><b>Keyboard.</b> <span className="kbd">/</span> searches jobs, <span className="kbd">N</span> starts an estimate, <span className="kbd">Esc</span> closes dialogs.</li>
        </ul>
      </Section>

      <Section title="Colour tokens">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
          {COLORS.map(([k, l]) => <div key={k} className="flex items-center gap-2 text-sm"><span className="w-9 h-9 rounded-md border shrink-0" style={{ background: `var(--${k === 'bad' ? 'bad' : k})` }} /><div><code className="text-xs">--{k}</code><div className="meta">{l}</div></div></div>)}
        </div>
      </Section>

      <Section title="Type scale">
        <div className="space-y-2">
          <div className="page-title">Page title · .page-title</div>
          <div className="text-lg font-semibold">Section title · text-lg font-semibold</div>
          <div className="label">Panel label · .label</div>
          <div className="text-sm">Body · text-sm</div>
          <div className="text-sm text-muted-foreground">Muted · text-sm text-muted-foreground</div>
          <div className="meta">Meta · .meta (client, numbers, dates)</div>
          <div className="text-2xl font-semibold num">$184,500.00 · metric value</div>
          <div className="meta">Typeface: Inter for the app; Barlow Condensed only for the CladCan name.</div>
        </div>
      </Section>

      <Section title="Buttons">
        <Sub title="Variants">
          <div className="flex flex-wrap gap-2 items-center">
            <button className="btn-primary"><Plus size={16} />Primary</button>
            <button className="btn"><Download size={15} />Secondary</button>
            <button className="btn-ghost">Ghost</button>
            <button className="btn-danger"><Trash2 size={15} />Delete</button>
            <button className="btn-sm"><Plus size={13} />Small</button>
            <button className="btn-icon" aria-label="Rename"><Pencil size={15} /></button>
            <button className="btn-icon danger" aria-label="Delete"><Trash2 size={15} /></button>
            <span className="chip">+ Section chip</span>
          </div>
        </Sub>
        <Sub title="States">
          <div className="flex flex-wrap gap-2"><button className="btn-primary" disabled>Disabled</button><button className="btn" disabled>Disabled</button>
            <div className="inline-flex rounded-full bg-muted p-1"><button className="seg seg-on">On</button><button className="seg">Off</button><button className="seg" disabled>Disabled</button></div></div>
        </Sub>
      </Section>

      <Section title="Status badges">
        <Sub title="StatusBadge (by meaning)"><div className="flex flex-wrap gap-2">{Object.keys(STATUS).map(k => <StatusBadge key={k} status={k} />)}</div></Sub>
        <Sub title="Badge tones"><div className="flex flex-wrap gap-2">{(['ok', 'warn', 'bad', 'info', 'violet', 'orange', 'neutral'] as Tone[]).map(t => <Badge key={t} tone={t}>{t}</Badge>)}</div></Sub>
      </Section>

      <Section title="Metrics and budget bars">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <MetricCard label="Budget · fixed" value="$76,730.00" tone="primary" sub="locked when the project started" />
          <MetricCard label="Actual cost to date" value="$58,466.00" sub="76% of the budget used"><div className="mt-2"><ProgressBar pct={76} size="sm" /></div></MetricCard>
          <MetricCard label="Budget left" value="$18,264.00" tone="ok" sub="budget less actual" />
          <MetricCard label="Budget left" value="-$4,200.00" tone="bad" sub="over budget" />
        </div>
        <Sub title="Stat grid (.stat-grid): related numbers split by hairlines, no boxes inside boxes">
          <div className="stat-grid grid-cols-2 lg:grid-cols-4">
            <MetricCard compact label="Received in November" value="$52,000" sub="1 payment" />
            <MetricCard compact label="Owing at end of November" value="$264,965" sub="HST included" />
            <MetricCard compact label="Holdback held" value="$20,849" />
            <MetricCard compact label="Paid to installers" value="$9,000" sub="$0 in cash" />
          </div>
        </Sub>
        <Sub title="ProgressBar: green under 90%, amber 90–100%, red over 100%">
          <div className="space-y-2 max-w-md">{[45, 94, 112].map(p => <ProgressBar key={p} pct={p} showPct />)}</div>
        </Sub>
      </Section>

      <Section title="Fields">
        <div className="grid sm:grid-cols-3 gap-3 max-w-3xl">
          <label className="text-sm font-medium space-y-1 block"><span>Text</span><input className="input" placeholder="Placeholder" /></label>
          <label className="text-sm font-medium space-y-1 block"><span>Number (accepts 10+5)</span><NumInput value={n} onChange={setN} /></label>
          <label className="text-sm font-medium space-y-1 block"><span>Locked</span><input className="input" value="Read only" disabled readOnly /></label>
        </div>
      </Section>

      <Section title="Panels and dialogs">
        <div className="card space-y-3">
          <PanelHead title="Collapsible panel" count={2} open={open} onToggle={() => setOpen(!open)} right={<button className="btn ml-auto"><Plus size={15} />Action</button>} />
          {open && <p className="text-sm text-muted-foreground">Panel content. Panels use .card; headings use PanelHead.</p>}
        </div>
        <button className="btn" onClick={() => setDlg(true)}>Open a dialog</button>
        {dlg && <Dialog title="Example dialog" onClose={() => setDlg(false)}>
          <p className="text-sm text-muted-foreground">Esc or a click outside closes it. Focus stays inside and returns to the button.</p>
          <div className="flex justify-end gap-2"><button className="btn" onClick={() => setDlg(false)}>Cancel</button><button className="btn-primary" onClick={() => setDlg(false)}>Confirm</button></div>
        </Dialog>}
      </Section>
    </div>
  );
}
