// A small pill that says where an installer's WSIB clearance stands: valid, expiring soon, expired or missing.
import { wsibStatus } from '@/lib/calc';

export default function WsibBadge({ expiry, hasCert = true, today }: { expiry: string | null | undefined; hasCert?: boolean; today?: string }) {
  const { state, days } = wsibStatus(expiry, today);
  if (state === 'none') return <span className="pill tone-gray" title="No WSIB expiry date on file">WSIB: no expiry date</span>;
  const noCert = !hasCert ? ' · no certificate on file' : '';
  if (state === 'expired') return <span className="pill tone-red" title={`WSIB certificate expired on ${expiry}`}>WSIB expired {expiry}{noCert}</span>;
  if (state === 'soon') return <span className="pill tone-amber" title={`WSIB certificate expires on ${expiry}`}>WSIB expires {days === 0 ? 'today' : `in ${days} day${days === 1 ? '' : 's'}`} ({expiry}){noCert}</span>;
  return <span className={`pill ${hasCert ? 'tone-green' : 'tone-amber'}`} title={`WSIB certificate valid until ${expiry}`}>WSIB valid to {expiry}{noCert}</span>;
}
