import { dateTimeIST } from '@/utils/date.utils';
import { Card } from '@/components/ui/Card';
import { Chip } from '@/components/ui/Chip';
import type { TripDetail } from '@/types/trip.types';

/** "Reported by driver" tag for problems the driver raised from the road. */
export function DriverTag({ source }: { source?: string }) {
  return source === 'DRIVER' ? <Chip tone="progress">Reported by driver</Chip> : null;
}

/** The consignee's own receipt, kept apart from the driver's Delivered status. */
export function ReceiptCard({ trip }: { trip: TripDetail }) {
  const r = trip.receipt;
  if (!r) return null;
  const bad = r.outcome !== 'ACCEPTED';
  const counts = [
    r.shortQty ? `${r.shortQty} short` : '',
    r.damagedQty ? `${r.damagedQty} damaged` : '',
  ].filter(Boolean);
  return (
    <Card className="p-5" aria-label="Consignee receipt">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">Consignee receipt</h2>
        <Chip tone={bad ? 'danger' : 'success'}>{r.label}</Chip>
      </div>
      <p className="mt-2 text-sm">
        Consignee receipt: {r.label}
        {counts.length ? `, ${counts.join(', ')}` : ''}
        {r.remarks ? ` — ${r.remarks}` : ''}
      </p>
      {r.rejectReason && <p className="mt-1 text-sm">Rejected: {r.rejectReason}</p>}
      <p className="mt-1 text-xs text-ink-muted">
        {r.receivedQty != null ? `${r.receivedQty} received · ` : ''}
        {r.confirmedAt ? `Confirmed ${dateTimeIST(r.confirmedAt)}` : r.receivedAt ? `Received ${dateTimeIST(r.receivedAt)}` : ''}
        {' · '}This is the consignee’s confirmation, separate from the driver marking the load delivered.
      </p>
    </Card>
  );
}

/** Which drivers carried this shipment, newest last. */
export function DriverHistoryCard({ trip }: { trip: TripDetail }) {
  if (!trip.driverHistory?.length) return null;
  return (
    <Card className="p-5">
      <h2 className="mb-3 text-base font-semibold">Driver history</h2>
      <ul className="flex flex-col gap-2 text-sm">
        {trip.driverHistory.map((d, i) => (
          <li key={i} className="rounded-xl border border-line-faint px-3 py-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold">{d.driverName}</span>
              {d.truckNumber && <span className="text-ink-muted">{d.truckNumber}</span>}
              {d.current && <Chip tone="success">Current</Chip>}
            </div>
            <div className="text-xs text-ink-muted">
              Assigned {dateTimeIST(d.assignedAt)}
              {d.assignedBy ? ` by ${d.assignedBy}` : ''}
              {d.acknowledgedAt ? ` · accepted ${dateTimeIST(d.acknowledgedAt)}` : ' · not yet accepted'}
              {d.endedAt ? ` · ended ${dateTimeIST(d.endedAt)}${d.endReason ? ` (${d.endReason})` : ''}` : ''}
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** Delay reports on the shipment, with who raised each. */
export function DelayReports({ trip }: { trip: TripDetail }) {
  if (!trip.delays?.length) return null;
  return (
    <Card className="p-5">
      <h2 className="mb-3 text-base font-semibold">Delay reports</h2>
      <ul className="flex flex-col gap-2 text-sm">
        {trip.delays.map((d, i) => (
          <li key={i}>
            {d.description}
            {d.location ? ` · ${d.location}` : ''}
            <span className="text-ink-muted"> · {dateTimeIST(d.at)}</span> <DriverTag source={d.source} />
          </li>
        ))}
      </ul>
    </Card>
  );
}
