import { stageOf } from '@/utils/trip.utils';
import { STAGES } from '@/constants/trip.constants';

/** The 7-stage progress bar under a shipment's header. On phones only the current step is named. */
export function TripStepper({ status }: { status: string }) {
  const current = stageOf(status);
  return (
    <ol aria-label="Shipment progress" className="grid grid-cols-7 gap-1">
      {STAGES.map((label, i) => {
        const done = i < current;
        const cur = i === current;
        return (
          <li key={label} aria-current={cur ? 'step' : undefined} className="min-w-0">
            <span aria-hidden="true" className={`block h-1 rounded-full ${done ? 'bg-brand' : cur ? 'bg-brand/50' : 'bg-line'}`} />
            <span
              className={`mt-1.5 block text-xs ${cur ? 'font-semibold text-ink max-md:whitespace-nowrap' : 'text-ink-muted max-md:sr-only'} ${cur && i > 3 ? 'max-md:-ml-24 max-md:text-right' : ''}`}
            >
              {label}
              {done && <span className="sr-only"> (done)</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
