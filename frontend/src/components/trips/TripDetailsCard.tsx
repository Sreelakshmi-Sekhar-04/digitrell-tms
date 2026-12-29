import { PartyBlock } from '@/components/trips/PartyBlock';
import { Card } from '@/components/ui/Card';
import { rupees } from '@/utils/format.utils';
import { dateShort, timeIST } from '@/utils/date.utils';
import type { TripDetail } from '@/types/trip.types';
import { materialLrLine } from '@/utils/booking.utils';
import { consignmentLine } from '@/utils/lr.utils';

export function TripDetailsCard({ trip }: { trip: TripDetail }) {
  return (
    <Card className="p-4">
      <h2 className="mb-3 text-lg font-semibold">Details</h2>
      <dl className="text-sm">
        <dt className="mt-2.5 border-t border-line-faint pt-2.5 text-xs text-ink-muted first:mt-0 first:border-0 first:pt-0">Pickup</dt>
        <dd className="mt-0.5 break-words font-medium">{trip.pickup ? <PartyBlock place={trip.pickup} party={trip.pickup.party} /> : '—'}</dd>
        <dt className="mt-2.5 border-t border-line-faint pt-2.5 text-xs text-ink-muted first:mt-0 first:border-0 first:pt-0">Delivery</dt>
        <dd className="mt-0.5 break-words font-medium">{trip.drop ? <PartyBlock place={trip.drop} party={trip.drop.party} /> : '—'}</dd>
        {trip.reportingAt && (
          <>
            <dt className="mt-2.5 border-t border-line-faint pt-2.5 text-xs text-ink-muted first:mt-0 first:border-0 first:pt-0">Reporting time</dt>
            <dd className="mt-0.5 break-words font-medium">
              {dateShort(trip.reportingAt)}, {timeIST(trip.reportingAt)}
            </dd>
          </>
        )}
        {trip.deliveryOrderNo && (
          <>
            <dt className="mt-2.5 border-t border-line-faint pt-2.5 text-xs text-ink-muted first:mt-0 first:border-0 first:pt-0">Delivery order</dt>
            <dd className="mt-0.5 break-words font-medium">{trip.deliveryOrderNo}</dd>
          </>
        )}
        <dt className="mt-2.5 border-t border-line-faint pt-2.5 text-xs text-ink-muted first:mt-0 first:border-0 first:pt-0">Carrier</dt>
        <dd className="mt-0.5 break-words font-medium">
          {trip.carrier ?? 'Not yet chosen'}
          {trip.amount != null ? ` · ${rupees(trip.amount)}` : ''}
        </dd>
        {trip.truck && (
          <>
            <dt className="mt-2.5 border-t border-line-faint pt-2.5 text-xs text-ink-muted first:mt-0 first:border-0 first:pt-0">Truck</dt>
            <dd className="mt-0.5 break-words font-medium">
              {trip.truck.number} · {trip.truck.driverName}
            </dd>
          </>
        )}
        {trip.reference && (
          <>
            <dt className="mt-2.5 border-t border-line-faint pt-2.5 text-xs text-ink-muted first:mt-0 first:border-0 first:pt-0">Reference</dt>
            <dd className="mt-0.5 break-words font-medium">{trip.reference}</dd>
          </>
        )}
        {(trip.materials ?? []).some((m) => materialLrLine(m)) && (
          <>
            <dt className="mt-2.5 border-t border-line-faint pt-2.5 text-xs text-ink-muted first:mt-0 first:border-0 first:pt-0">Invoices</dt>
            <dd className="mt-0.5 break-words font-medium">
              {(trip.materials ?? []).map((m, i) =>
                materialLrLine(m) ? (
                  <div key={i}>
                    {m.name}: {materialLrLine(m)}
                  </div>
                ) : null,
              )}
            </dd>
          </>
        )}
        {trip.consignment && (
          <>
            <dt className="mt-2.5 border-t border-line-faint pt-2.5 text-xs text-ink-muted first:mt-0 first:border-0 first:pt-0">LR terms</dt>
            <dd className="mt-0.5 break-words font-medium">{consignmentLine(trip.consignment)}</dd>
          </>
        )}
        {trip.receiverContact && (
          <>
            <dt className="mt-2.5 border-t border-line-faint pt-2.5 text-xs text-ink-muted first:mt-0 first:border-0 first:pt-0">Receiver</dt>
            <dd className="mt-0.5 break-words font-medium">{trip.receiverContact}</dd>
          </>
        )}
        {trip.notes && (
          <>
            <dt className="mt-2.5 border-t border-line-faint pt-2.5 text-xs text-ink-muted first:mt-0 first:border-0 first:pt-0">Notes</dt>
            <dd className="mt-0.5 break-words font-medium">{trip.notes}</dd>
          </>
        )}
      </dl>
    </Card>
  );
}
