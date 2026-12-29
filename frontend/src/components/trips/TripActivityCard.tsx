import { Card } from '@/components/ui/Card';
import { Timeline } from '@/components/ui/Timeline';
import { dateTimeIST } from '@/utils/date.utils';
import type { TripDetail } from '@/types/trip.types';

export function TripActivityCard({ trip }: { trip: TripDetail }) {
  return (
    <Card className="p-4">
      <h2 className="mb-3 text-lg font-semibold">Activity</h2>
      <Timeline items={trip.activity.map((a) => ({ when: dateTimeIST(a.at), who: a.actor, text: a.text }))} />
    </Card>
  );
}
