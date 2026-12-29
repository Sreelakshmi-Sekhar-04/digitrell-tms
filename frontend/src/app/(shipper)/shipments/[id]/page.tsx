'use client';

import { useVehicleTypes } from '@/hooks/useVehicleTypes';
import Link from 'next/link';
import { useApi } from '@/hooks/useApi';
import { tonnes } from '@/utils/format.utils';
import { dateShort } from '@/utils/date.utils';
import type { TripDetail } from '@/types/trip.types';
import { TripStatusChip } from '@/components/ui/Chip';
import { riskText } from '@/utils/trip.utils';
import { Card, EmptyState, Skeleton } from '@/components/ui/Card';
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

export default function TripPage({ params }: { params: { id: string } }) {
  const { truckLabel } = useVehicleTypes();
  const res = useApi<{ trip: TripDetail }>(`/trips/${params.id}`);
  const trip = res.data?.trip;

  if (res.loading && !trip) return <Skeleton lines={5} />;
  if (res.error || !trip) {
    return (
      <Card>
        <EmptyState
          title="Shipment not found"
          action={
            <Link href="/shipments" className="underline">
              Back to shipments
            </Link>
          }
        >
          {res.error ?? 'It may have been removed.'}
        </EmptyState>
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-[13px] text-ink-muted">
        <Link href="/shipments" className="font-semibold text-brand-dark hover:underline">
          ← Shipments
        </Link>
        <span aria-hidden="true">/</span>
        <span className="font-semibold text-ink">{trip.number}</span>
      </nav>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-[26px] font-bold">
              {trip.origin} → {trip.destination}
            </h1>
            <TripStatusChip status={trip.status} />
          </div>
          {trip.riskReason && (
            <p className="mt-1.5 text-sm font-semibold text-[#6B4300]" data-testid="risk-reason">
              {riskText(trip.riskReason)}
            </p>
          )}
          <p className="mt-1.5 text-sm text-ink-muted">
            {trip.number} · {truckLabel(trip.truckType)}
            {trip.bodyType ? ` · ${trip.bodyType} body` : ''} · {tonnes(trip.weightTonnes)} · Pickup{' '}
            {dateShort(trip.pickupDate)}
          </p>
          <ul className="mt-1 text-sm text-ink-muted" aria-label="Materials">
            {materialLines(trip).map((l) => (
              <li key={l}>{l}</li>
            ))}
            {trip.oversized && <li className="font-semibold text-ink">Oversized / dimension-sensitive cargo</li>}
          </ul>
        </div>
        <TripActions trip={trip} onChanged={res.reload} />
      </div>
      {trip.status !== 'CANCELLED' && <TripStepper status={trip.status} />}
      <TripTaskPanel trip={trip} onChanged={res.reload} />
      <ReasonCard trip={trip} onChanged={res.reload} />
      <ClaimsCard trip={trip} onChanged={res.reload} />
      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-3">
        <TripDetailsCard trip={trip} />
        <DocumentsCard trip={trip} />
        <InvoiceTaxCard trip={trip} />
        <TripActivityCard trip={trip} />
      </div>
    </div>
  );
}
