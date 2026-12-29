import { dateTimeIST } from '@/utils/date.utils';
import type { LoadDetail } from '@/types/carrier.types';
import { Card } from '@/components/ui/Card';

/** The activity log of a load. */
export function LoadActivityCard({ load: l }: { load: LoadDetail }) {
  return (
    <Card className="p-4">
      <h2 className="mb-2 text-base font-semibold">Activity</h2>
      <ol className="flex flex-col gap-2.5 text-sm">
        {l.activity.map((a, i) => (
          <li key={i} className="grid grid-cols-[96px_1fr] gap-2">
            <span className="text-xs text-ink-muted tabular">{dateTimeIST(a.at)}</span>
            <span>{a.text}</span>
          </li>
        ))}
      </ol>
    </Card>
  );
}
