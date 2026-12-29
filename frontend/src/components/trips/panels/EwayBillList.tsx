import { Banner } from '@/components/ui/Banner';
import { useApi } from '@/hooks/useApi';
import { EWB_SOURCE_LABEL, EWB_STATUS_UI } from '@/constants/eway.constants';
import { dateTimeIST } from '@/utils/date.utils';
import { openShipperEwb } from '@/utils/document.utils';
import { Chip } from '@/components/ui/Chip';
import type { ShipperEwbList } from '@/types/trip.types';

/**
 * The e-way bills the carrier made for this shipment, view only: number, status, valid till, vehicle and a
 * print link. The shipper never generates or cancels one; the carrier does. `pending` is shown when none exists.
 */
export function EwayBillList({ tripId, pending }: { tripId: string; pending: string }) {
  const res = useApi<ShipperEwbList>(`/trips/${tripId}/eway`);
  const bills = res.data?.ewayBills ?? [];
  if (res.loading && !res.data) return <p className="py-2 text-sm text-ink-muted">Loading e-way bills...</p>;
  if (res.error) return <p className="py-2 text-sm text-ink-muted">E-way bills could not be loaded.</p>;
  return (
    <div data-testid="eway-list" className="flex flex-col">
      {bills.length === 0 && (
        <div className="flex items-center justify-between gap-2 py-2 text-sm">
          <span>E-way bill</span>
          <Chip tone="neutral">{pending}</Chip>
        </div>
      )}
      {bills.map((b) => {
        const ui = EWB_STATUS_UI[b.status] ?? { label: b.status, tone: 'neutral' as const };
        return (
          <div key={b.id} className="flex flex-col gap-1 border-b border-line-faint py-2 text-sm last:border-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="break-all font-semibold">E-way bill {b.number ?? '(being generated)'}</span>
              <span className="flex flex-wrap gap-1.5">
                {b.isMock && <Chip tone="danger">Mock – not valid</Chip>}
                <Chip tone={b.expiredNow || b.status === 'EXPIRED' ? 'danger' : ui.tone}>{b.expiredNow ? 'Expired' : ui.label}</Chip>
              </span>
            </div>
            <p className="text-xs text-ink-muted">
              {b.invoiceNumber ? `Invoice ${b.invoiceNumber} · ` : ''}
              {b.validUntil ? `Valid till ${dateTimeIST(b.validUntil)}` : 'Validity starts when a vehicle is added'}
              {b.vehicleNo ? ` · Vehicle ${b.vehicleNo}` : ''}
            </p>
            <p className="text-xs text-ink-muted">
              {EWB_SOURCE_LABEL[b.source] ?? b.source}
              {b.number && b.status !== 'PENDING' && (
                <>
                  {' · '}
                  <button
                    type="button"
                    onClick={() => openShipperEwb(tripId, b.id)}
                    className="min-h-[24px] font-semibold text-brand-dark underline"
                  >
                    View / print
                  </button>
                </>
              )}
            </p>
          </div>
        );
      })}
      {(res.data?.dataRequests.length ?? 0) > 0 && (
        <Banner tone="action" className="mt-2">
          The carrier asked for invoice or tax details. Fill them in under Invoice and tax details.
        </Banner>
      )}
    </div>
  );
}
