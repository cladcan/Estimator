'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';

/** A button that opens a small panel below it. The panel closes on Escape or a click outside. */
export default function Popover({ button, children, align = 'left', className = '', panelClass = 'w-56' }: {
  button: (p: { open: boolean; toggle: () => void }) => ReactNode;
  children: (close: () => void) => ReactNode;
  align?: 'left' | 'right'; className?: string; panelClass?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const click = (ev: MouseEvent) => { if (ref.current && !ref.current.contains(ev.target as Node)) setOpen(false); };
    const key = (ev: KeyboardEvent) => { if (ev.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', click); document.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', click); document.removeEventListener('keydown', key); };
  }, [open]);
  return (
    <div className={`relative ${className}`} ref={ref}>
      {button({ open, toggle: () => setOpen(o => !o) })}
      {open && <div className={`menu absolute z-40 mt-1 ${align === 'right' ? 'right-0' : 'left-0'} ${panelClass}`}>{children(() => setOpen(false))}</div>}
    </div>
  );
}
