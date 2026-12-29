import { Card } from '@/components/ui/Card';
import { timeIST } from '@/utils/date.utils';
import { OfferList } from '@/components/trips/OfferList';
import { QuoteCompare } from '@/components/trips/QuoteCompare';
import { Countdown } from '@/components/trips/Countdown';
import { ExtendOffer } from '@/components/trips/panels/ExtendOffer';
import type { TripPanelProps } from '@/types/trip.types';

/**
 * While offering. Older trips: who has the shipment now, who is waiting in line, who passed.
 * Contract: every open offer at once. Broadcast: the quotes side by side, to award one.
 */
export function OfferPanel({ trip, onChanged }: TripPanelProps) {
  if (trip.sourcingMode === 'BROADCAST') return <QuoteCompare trip={trip} onChanged={onChanged} />;

  if (trip.sourcingMode === 'CONTRACT') {
    const open = trip.quotes.filter((q) => q.status === 'REQUESTED').length;
    return (
      <Card className="p-4">
        <h2 className="text-lg font-semibold">
          {open === 1 ? `Offered to ${trip.quotes.find((q) => q.status === 'REQUESTED')?.carrier ?? 'one carrier'} at the contract rate` : `Offered to ${open} carriers at the contract rate`}
        </h2>
        <p className="mt-1 text-sm text-ink-muted">
          {open === 1 ? 'Only this carrier has the enquiry. If they pass or don’t answer in time, you can broadcast it.' : 'The first carrier to accept gets the shipment and the others are released.'}
          {trip.quoteDeadline && (
            <>
              {' '}
              Answers due: <Countdown until={trip.quoteDeadline} />.
            </>
          )}
        </p>
        <OfferList trip={trip} />
        <ExtendOffer trip={trip} onChanged={onChanged} />
      </Card>
    );
  }

  const offered = trip.quotes.find((q) => q.status === 'REQUESTED');
  return (
    <Card className="p-4">
      <div className="flex flex-wrap justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">
            {offered ? `Offered to ${offered.carrier}` : 'Offering the shipment'}
          </h2>
          <p className="mt-1 text-sm text-ink-muted">
            {`The shipment goes to one carrier at a time, at its contract rate, lowest first. If a carrier passes or doesn't answer${trip.quoteDeadline ? ` by ${timeIST(trip.quoteDeadline)}` : ''}, it moves to the next.`}
          </p>
        </div>
      </div>
      <OfferList trip={trip} />
      <ExtendOffer trip={trip} onChanged={onChanged} />
    </Card>
  );
}
