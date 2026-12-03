import { dateTimeIST } from '@/utils/date.utils';
import type { LoadDetail } from '@/types/carrier.types';

/** The event timeline: what was recorded, newest last. */
export function EventTimeline({ load }: { load: LoadDetail }) {
  const ev = load.execution?.tracking.events ?? [];
  if (!ev.length) return <p className="text-sm text-ink-muted">Nothing recorded yet.</p>;
  return (
    <ol aria-label="Trip events" className="flex flex-col gap-2 text-sm" data-testid="event-timeline">
      {ev.map((e, i) => (
        <li key={i} className="grid grid-cols-[110px_1fr] gap-2">
          <span className="text-xs text-ink-muted tabular">{dateTimeIST(e.at)}</span>
          <span>
            <span className="font-semibold">{e.label}</span>
            {e.location ? ` · ${e.location}` : ''}
            {e.eta ? ` · ETA ${dateTimeIST(e.eta)}` : ''}
            {e.detail ? ` · ${e.detail}` : ''}
          </span>
        </li>
      ))}
    </ol>
  );
}
