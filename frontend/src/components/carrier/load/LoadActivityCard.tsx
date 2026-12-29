import { dateTimeIST } from '@/utils/date.utils';
import type { LoadDetail } from '@/types/carrier.types';
import { Card } from '@/components/ui/Card';
import { Timeline } from '@/components/ui/Timeline';

/** The activity log of a load. */
export function LoadActivityCard({ load: l }: { load: LoadDetail }) {
  return (
    <Card className="p-4">
      <h2 className="mb-3 text-lg font-semibold">Activity</h2>
      <Timeline items={l.activity.map((a) => ({ when: dateTimeIST(a.at), text: a.text }))} />
    </Card>
  );
}
