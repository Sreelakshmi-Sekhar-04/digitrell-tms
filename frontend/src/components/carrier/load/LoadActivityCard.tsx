import { dateTimeIST } from '@/utils/date.utils';
import type { LoadDetail } from '@/types/carrier.types';
import { Card } from '@/components/ui/Card';

/** The activity log of a load. */
export function LoadActivityCard({ load: l }: { load: LoadDetail }) {
  return (
    <Card className="p-5">
      <h2 className="mb-3 text-base font-bold">Activity</h2>
      <ol className="flex flex-col gap-2.5 text-sm">
        {l.activity.map((a, i) => (
          <li key={i} className="grid grid-cols-[92px_1fr] gap-2">
            <span className="text-xs text-ink-muted tabular">{dateTimeIST(a.at)}</span>
            <span>{a.text}</span>
          </li>
        ))}
      </ol>
    </Card>
  );
}
