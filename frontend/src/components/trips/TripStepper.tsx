import { Card } from '@/components/ui/Card';
import { stageOf } from '@/utils/trip.utils';
import { STAGES } from '@/constants/trip.constants';

/** The 7-stage progress bar at the top of a shipment. */
export function TripStepper({ status }: { status: string }) {
  const current = stageOf(status);
  return (
    <Card className="relative overflow-x-auto px-5 py-4">
      <ol aria-label="Shipment progress" className="grid min-w-[720px] grid-cols-7 gap-2">
        {STAGES.map((label, i) => {
          const done = i < current;
          const cur = i === current;
          return (
            <li key={label} aria-current={cur ? 'step' : undefined} className="flex flex-col gap-2">
              <div className="flex items-center gap-1.5">
                <span
                  className={`h-3.5 w-3.5 flex-none rounded-full ${done ? 'bg-brand' : cur ? 'border-[3px] border-brand bg-white' : 'border-2 border-[#A7B4B0] bg-white'}`}
                />
                {i < STAGES.length - 1 && <span className={`h-0.5 flex-1 ${done ? 'bg-brand' : 'bg-[#D5DDDA]'}`} />}
              </div>
              <span className={`text-[13px] ${cur ? 'font-bold text-ink' : done ? 'text-ink-soft' : 'text-ink-muted'}`}>
                {label}
                {done && <span className="sr-only"> (done)</span>}
              </span>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}
