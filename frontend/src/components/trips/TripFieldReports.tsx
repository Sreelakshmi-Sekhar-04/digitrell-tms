import { dateTimeIST } from '@/utils/date.utils';
import { Card } from '@/components/ui/Card';
import { Chip } from '@/components/ui/Chip';
import type { TripDetail } from '@/types/trip.types';

/** "Reported by driver" tag for problems the driver raised from the road. */
export function DriverTag({ source }: { source?: string }) {
  return source === 'DRIVER' ? <Chip tone="progress">Reported by driver</Chip> : null;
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
