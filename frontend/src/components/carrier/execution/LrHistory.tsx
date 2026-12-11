'use client';

import { useApi } from '@/hooks/useApi';
import { dateTimeIST } from '@/utils/date.utils';
import type { LrHistoryResponse } from '@/types/carrier.types';

/** Every LR number issued for the shipment; voided ones stay with their reason. Hidden until there is one. */
export function LrHistory({ loadId, refreshKey }: { loadId: string; refreshKey: string }) {
  const res = useApi<LrHistoryResponse>(`/carrier/loads/${loadId}/lr/history?k=${encodeURIComponent(refreshKey)}`);
  const rows = res.data?.history ?? [];
  if (!rows.length) return null;
  return (
    <div className="mt-4" data-testid="lr-history">
      <h4 className="mb-1 text-[13px] font-bold">LR history</h4>
      <ul className="flex flex-col gap-1 text-sm">
        {rows.map((h) => (
          <li key={h.id} className={h.isVoid ? 'text-ink-muted' : ''}>
            <span className="font-semibold tabular">{h.number}</span> · issued {dateTimeIST(h.issuedAt)}
            {h.issuedBy ? ` by ${h.issuedBy}` : ''}
            {h.isVoid && (
              <>
                {' '}
                · <span className="text-tone-danger">void</span>
                {h.voidedAt ? ` ${dateTimeIST(h.voidedAt)}` : ''}: {h.voidReason}
              </>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
