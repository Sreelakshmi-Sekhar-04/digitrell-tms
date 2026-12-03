import { Card } from '@/components/ui/Card';
import { dateTimeIST } from '@/utils/date.utils';
import type { TripDetail } from '@/types/trip.types';

export function TripActivityCard({ trip }: { trip: TripDetail }) {
  return (
    <Card className="p-5">
      <h2 className="mb-3 text-base font-semibold">Activity</h2>
      <ol className="flex flex-col gap-2.5 text-[13px]">
        {trip.activity.map((a, i) => (
          <li key={i} className="grid grid-cols-[92px_1fr] gap-2">
            <span className="text-ink-muted">{dateTimeIST(a.at)}</span>
            <span>
              {a.text}
              <span className="text-ink-muted"> · {a.actor}</span>
            </span>
          </li>
        ))}
      </ol>
    </Card>
  );
}
