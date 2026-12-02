import { Card } from '@/components/ui/Card';
import { timeIST } from '@/utils/date.utils';
import { OfferList } from '@/components/trips/OfferList';
import { ExtendOffer } from '@/components/trips/panels/ExtendOffer';
import type { TripPanelProps } from '@/types/trip.types';

/** While offering: who has the load now, who is waiting in line, and who passed. */
export function OfferPanel({ trip, onChanged }: TripPanelProps) {
  const offered = trip.quotes.find((q) => q.status === 'REQUESTED');
  return (
    <Card className="p-5">
      <div className="flex flex-wrap justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">{offered ? `Offered to ${offered.carrier}` : 'Offering the load'}</h2>
          <p className="mt-1 text-sm text-ink-muted">
            {`The load goes to one carrier at a time, at its contract rate, lowest first. If a carrier passes or doesn't answer${trip.quoteDeadline ? ` by ${timeIST(trip.quoteDeadline)}` : ''}, it moves to the next.`}
          </p>
        </div>
      </div>
      <OfferList trip={trip} />
      <ExtendOffer trip={trip} onChanged={onChanged} />
    </Card>
  );
}
