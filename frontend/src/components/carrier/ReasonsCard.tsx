'use client';

import { useApi } from '@/hooks/useApi';
import { Card } from '@/components/ui/Card';
import { ago } from '@/utils/date.utils';
import type { ReasonView } from '@/types/trip.types';

const etaText = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' });

/**
 * Why the load is late or changed: history from both sides, newest first (the carrier's reported problems and
 * reasons, and the shipper's reasons). Read only: the carrier gives a reason through Report a problem.
 */
export function ReasonsCard({ loadId, shipper }: { loadId: string; number?: string; shipper: string; onChanged?: () => void }) {
  const res = useApi<{ reasons: ReasonView[] }>(`/carrier/loads/${loadId}/reasons`);
  const rows = res.data?.reasons ?? [];

  return (
    <Card className="flex flex-col gap-2 p-5">
      <h2 className="text-base font-semibold">Reasons</h2>
      {!res.data && !res.error && <p className="text-[13.5px] text-ink-muted">Loading…</p>}
      {res.error && <p className="text-[13.5px] text-ink-muted">{res.error}</p>}
      {res.data && rows.length === 0 && (
        <p className="text-[13.5px] text-ink-muted">No reasons yet. Use Report a problem to tell {shipper} why the load is late.</p>
      )}
      {rows.map((r) => (
        <p key={`${r.source}-${r.id}`} className="text-[13.5px]">
          <span className="font-semibold">{r.side === 'SHIPPER' ? `${shipper}:` : 'You:'}</span> {r.text}
          {r.eta && <span className="text-ink-muted"> · new ETA {etaText(r.eta)}</span>}
          <span className="text-ink-muted"> · {ago(r.createdAt)} ago</span>
        </p>
      ))}
    </Card>
  );
}
