import { Card } from '@/components/ui/Card';
import { TripStatusChip } from '@/components/ui/Chip';
import { OfferPanel } from '@/components/trips/OfferPanel';
import { NoCarrierPanel } from '@/components/trips/NoCarrierPanel';
import { AwardedPanel, WaitingForLr } from '@/components/trips/TripWaitingPanels';
import { ReadyPanel } from '@/components/trips/panels/ReadyPanel';
import { TransitPanel } from '@/components/trips/panels/TransitPanel';
import { DeliveryCodeCard } from '@/components/trips/panels/DeliveryCodeCard';
import { PodReviewPanel } from '@/components/trips/panels/PodReviewPanel';
import { PodAcceptedPanel } from '@/components/trips/panels/PodAcceptedPanel';
import { InvoicePanel } from '@/components/trips/panels/InvoicePanel';
import { OnHoldPanel } from '@/components/trips/panels/OnHoldPanel';
import { CancelledPanel, DelayNote } from '@/components/trips/panels/CancelledPanel';
import type { TripPanelProps } from '@/types/trip.types';

/** The one panel that matches the shipment's current status. */
export function TripTaskPanel({ trip, onChanged }: TripPanelProps) {
  if (trip.status === 'AWARDED') return <AwardedPanel trip={trip} />;
  if (trip.status === 'QUOTES_REQUESTED' && trip.noCarrierAccepted)
    return <NoCarrierPanel trip={trip} onChanged={onChanged} />;
  if (trip.status === 'QUOTES_REQUESTED' || (trip.status === 'QUOTES_RECEIVED' && trip.sourcingMode))
    return <OfferPanel trip={trip} onChanged={onChanged} />;
  if (trip.status === 'TRUCK_CONFIRMED') return <WaitingForLr trip={trip} />;
  if (trip.status === 'READY_FOR_PICKUP') return <ReadyPanel trip={trip} onChanged={onChanged} />;
  if (trip.status === 'IN_TRANSIT')
    return (
      <>
        <TransitPanel trip={trip} onChanged={onChanged} />
        <DeliveryCodeCard trip={trip} onChanged={onChanged} />
        <DelayNote trip={trip} />
      </>
    );
  if (trip.status === 'ON_HOLD') return <OnHoldPanel trip={trip} onChanged={onChanged} />;
  if (trip.status === 'CANCELLED') return <CancelledPanel trip={trip} />;
  if (trip.status === 'DELIVERED') return <PodReviewPanel trip={trip} onChanged={onChanged} />;
  if (trip.status === 'POD_RECEIVED') return <PodAcceptedPanel trip={trip} onChanged={onChanged} />;
  if ((trip.status === 'INVOICED' || trip.status === 'CLOSED') && trip.invoice)
    return <InvoicePanel trip={trip} onChanged={onChanged} />;
  return (
    <Card className="p-5">
      <h2 className="text-lg font-semibold">
        <TripStatusChip status={trip.status} />
      </h2>
      <p className="mt-2 text-sm text-ink-muted">{trip.nextStep}</p>
    </Card>
  );
}
