import { Card } from '@/components/ui/Card';
import { rupees } from '@/utils/format.utils';
import { OfferList } from '@/components/trips/OfferList';
import type { TripDetail } from '@/types/trip.types';

export function AwardedPanel({ trip }: { trip: TripDetail }) {
  const won = trip.quotes.find((q) => q.isWinner);
  return (
    <Card className="p-5">
      <h2 className="text-lg font-semibold">
        {won?.isContract === false || trip.sourcingMode === 'BROADCAST'
          ? `Awarded to ${trip.carrier} at ${rupees(trip.amount)}`
          : `Accepted by ${trip.carrier} at ${rupees(trip.amount)} (contract rate)`}
      </h2>
      <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">
        Next: the carrier assigns a truck and driver. You&apos;ll get the truck number, driver contact, usually within 2
        hours; then the carrier issues the LR.
      </p>
      <OfferList trip={trip} />
    </Card>
  );
}

export function WaitingForLr({ trip }: { trip: TripDetail }) {
  return (
    <Card className="p-5">
      <h2 className="text-lg font-semibold">Truck assigned · carrier to issue the LR</h2>
      <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">
        {trip.carrier} has assigned {trip.truck?.number ?? 'a truck'}
        {trip.truck?.driverName ? ` with ${trip.truck.driverName}` : ''}. The shipment is ready for pickup once the
        carrier issues the LR; you can view and print it here then.
      </p>
    </Card>
  );
}
