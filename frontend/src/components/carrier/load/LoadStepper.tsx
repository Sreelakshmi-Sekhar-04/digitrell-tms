import { STAGES } from '@/constants/trip.constants';

/** The seven-step progress bar at the top of a load: slim bars, labels from tablet width. */
export function LoadStepper({ stage }: { stage: number }) {
  const labels = STAGES.map((l) => (l === 'Quotes' ? 'Offer' : l));
  return (
    <ol aria-label="Shipment progress" className="grid grid-cols-7 gap-1">
      {labels.map((label, i) => {
        const done = i < stage;
        const cur = i === stage;
        return (
          <li key={label} aria-current={cur ? 'step' : undefined} className="min-w-0">
            <span aria-hidden="true" className={`block h-1 rounded-full ${done ? 'bg-brand' : cur ? 'bg-brand/50' : 'bg-line'}`} />
            <span className={`mt-1 block text-xs max-md:sr-only ${cur ? 'font-semibold text-ink' : 'text-ink-muted'}`}>
              {label}
              {done && <span className="sr-only"> (done)</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
