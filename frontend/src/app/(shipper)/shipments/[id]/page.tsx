'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useVehicleTypes } from '@/hooks/useVehicleTypes';
import { useApi } from '@/hooks/useApi';
import { tonnes } from '@/utils/format.utils';
import { dateShort } from '@/utils/date.utils';
import type { TripDetail } from '@/types/trip.types';
import { TripStatusChip } from '@/components/ui/Chip';
import { riskText } from '@/utils/trip.utils';
import { Card, EmptyState, PageHeader, Skeleton } from '@/components/ui/Card';
import { LinkButton } from '@/components/ui/Button';
import { Menu } from '@/components/ui/Menu';
import { TripActions } from '@/components/trips/panels/TripActions';
import { ClaimsCard } from '@/components/trips/panels/ClaimsCard';
import { DocumentsCard } from '@/components/trips/panels/DocumentsCard';
import { InvoiceTaxCard } from '@/components/trips/panels/InvoiceTaxCard';
import { TripStepper } from '@/components/trips/TripStepper';
import { TripTaskPanel } from '@/components/trips/TripTaskPanel';
import { ReasonCard } from '@/components/trips/ReasonCard';
import { TripDetailsCard } from '@/components/trips/TripDetailsCard';
import { TripActivityCard } from '@/components/trips/TripActivityCard';
import { materialLines } from '@/utils/booking.utils';
import { lastShipmentsList } from '@/utils/list-return.utils';

export default function TripPage({ params }: { params: { id: string } }) {
  const router = useRouter();
  const { truckLabel } = useVehicleTypes();
  const res = useApi<{ trip: TripDetail }>(`/trips/${params.id}`);
  const trip = res.data?.trip;
  const [listUrl, setListUrl] = useState('/shipments');
  useEffect(() => setListUrl(lastShipmentsList()), []);

  if (res.loading && !trip) return <Skeleton lines={5} />;
  if (res.error || !trip) {
    return (
      <Card>
        <EmptyState
          title="Shipment not found"
          action={
            <LinkButton href={listUrl} variant="secondary">
              Back to shipments
            </LinkButton>
          }
        >
          {res.error ?? 'It may have been removed.'}
        </EmptyState>
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div>
        <PageHeader
          title={`${trip.origin} → ${trip.destination}`}
          breadcrumbs={[{ label: 'Shipments', href: listUrl }, { label: trip.number }]}
          subtitle={
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <TripStatusChip status={trip.status} />
              <span>
                {trip.number} · {truckLabel(trip.truckType)}
                {trip.bodyType ? ` · ${trip.bodyType} body` : ''} · {tonnes(trip.weightTonnes)} · Pickup {dateShort(trip.pickupDate)}
              </span>
            </span>
          }
          actions={
            <>
              <TripActions trip={trip} onChanged={res.reload} />
              <Menu
                label={`More actions for ${trip.number}`}
                variant="secondary"
                items={[{ label: 'Repeat this shipment', icon: 'repeat', onClick: () => router.push(`/shipments/new?repeat=${trip.id}`) }]}
              />
            </>
          }
        />
        {trip.riskReason && (
          <p className="mt-1 text-sm font-semibold text-tone-action-ink" data-testid="risk-reason">
            {riskText(trip.riskReason)}
          </p>
        )}
        <ul className="mt-1 text-sm text-ink-muted" aria-label="Materials">
          {materialLines(trip).map((l) => (
            <li key={l}>{l}</li>
          ))}
          {trip.oversized && <li className="font-semibold text-ink">Oversized / dimension-sensitive cargo</li>}
        </ul>
      </div>
      {trip.status !== 'CANCELLED' && <TripStepper status={trip.status} />}
      {/* Task and history on the left, facts and documents on the right; on phones the facts come before the history. */}
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px] lg:grid-rows-[auto_1fr]">
        <div className="flex min-w-0 flex-col gap-4 lg:col-start-1 lg:row-start-1">
          <TripTaskPanel trip={trip} onChanged={res.reload} />
          <ClaimsCard trip={trip} onChanged={res.reload} />
          <ReasonCard trip={trip} onChanged={res.reload} />
        </div>
        <aside aria-label="Shipment facts" className="flex min-w-0 flex-col gap-4 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <TripDetailsCard trip={trip} />
          <DocumentsCard trip={trip} />
          <InvoiceTaxCard trip={trip} />
        </aside>
        <div className="min-w-0 lg:col-start-1 lg:row-start-2">
          <TripActivityCard trip={trip} />
        </div>
      </div>
    </div>
  );
}
