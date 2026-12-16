import Link from 'next/link';
import { ChevronRight, LayoutDashboard } from 'lucide-react';

export type Crumb = { label: string; href?: string };

/**
 * Where you are, on the navy band at the top of an inner page: "Jobs › Projects › 25 Parkette Pl".
 * The first crumb is always the Jobs dashboard; the last is the current page and isn't a link.
 */
export default function Breadcrumb({ items }: { items: Crumb[] }) {
  const all: Crumb[] = [{ label: 'Jobs', href: '/' }, ...items];
  return (
    <nav aria-label="Breadcrumb" className="crumbs">
      <ol className="flex flex-wrap items-center gap-1">
        {all.map((c, i) => {
          const last = i === all.length - 1;
          return (
            <li key={i} className="flex items-center gap-1 min-w-0">
              {i > 0 && <ChevronRight size={14} className="crumb-sep" aria-hidden="true" />}
              {c.href && !last
                ? <Link href={c.href} className="crumb-link">{i === 0 && <LayoutDashboard size={14} aria-hidden="true" />}{c.label}</Link>
                : <span className={`${last ? "crumb-current" : "crumb-mid"} truncate`} aria-current={last ? "page" : undefined}>{c.label}</span>}
            </li>);
        })}
      </ol>
    </nav>
  );
}
