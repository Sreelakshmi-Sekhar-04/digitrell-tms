import { Card } from '@/components/ui/Card';
import { dateTimeIST } from '@/utils/date.utils';
import type { TripDetail } from '@/types/trip.types';

export function TripActivityCard({ trip }: { trip: TripDetail }) {
  return (
    <Card className="p-4">
      <h2 className="mb-3 text-lg font-semibold">Activity</h2>
      <ol className="text-sm">
        {trip.activity.map((a, i) => (
          <li key={i} className="relative grid grid-cols-[12px_1fr] gap-2.5 pb-3 last:pb-0">
            <span aria-hidden="true" className="relative">
              <span className={`absolute left-[3px] top-[7px] h-1.5 w-1.5 rounded-full ${i === 0 ? 'bg-brand' : 'bg-line-strong'}`} />
              {i < trip.activity.length - 1 && <span className="absolute -bottom-3 left-[5.5px] top-[17px] w-px bg-line" />}
            </span>
            <span className="min-w-0">
              <span className="block">
                {a.text}
                <span className="text-ink-muted"> · {a.actor}</span>
              </span>
              <span className="block text-xs text-ink-muted">{dateTimeIST(a.at)}</span>
            </span>
          </li>
        ))}
      </ol>
    </Card>
  );
}
