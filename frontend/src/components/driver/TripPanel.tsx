'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Button, LinkButton } from '@/components/ui/Button';
import { Card, EmptyState, Skeleton } from '@/components/ui/Card';
import { TripDetail, TripHeader } from '@/components/driver/TripDetail';
import { TripSteps } from '@/components/driver/TripSteps';
import { TripMoney } from '@/components/driver/TripMoney';
import { SectionLabel } from '@/components/driver/DriverParts';
import { useDriverTrip, useOneAtATime } from '@/hooks/useDriverTrip';
import { acknowledge } from '@/utils/driver.api';
import { dateTimeIST } from '@/utils/date.utils';

/** One trip: acknowledge, update steps, details and money. On a laptop it is the right-hand side of the trip list. */
export function TripPanel({ id }: { id: string }) {
  const { trip, error, notFound, loading, reload } = useDriverTrip(id);
  const { busy, run } = useOneAtATime();
  const [ackError, setAckError] = useState('');
  const [said, setSaid] = useState('');

  if (loading) return <Skeleton lines={5} />;
  if (notFound)
    return (
      <Card data-testid="driver-not-yours">
        <EmptyState
          title="That shipment is not assigned to you"
          action={
            <LinkButton href="/driver" className="min-h-[48px]">
              Back to my trips
            </LinkButton>
          }
        >
          It may have been given to another driver, or cancelled.
        </EmptyState>
      </Card>
    );
  if (!trip)
    return (
      <Card>
        <EmptyState title="Can't load this trip" action={<Button variant="secondary" onClick={reload}>Try again</Button>}>
          <span role="alert">{error}</span>
        </EmptyState>
      </Card>
    );

  const ack = async () => {
    setAckError('');
    const msg = await run(() => acknowledge(trip.id));
    if (msg) setAckError(msg);
    else await reload();
  };

  return (
    <div className="flex flex-col gap-3">
      <Link href="/driver" className="inline-flex min-h-[44px] items-center text-sm font-semibold text-brand-dark lg:hidden">
        <span aria-hidden="true">←</span>&nbsp;My trips
      </Link>
      <TripHeader trip={trip} />
      <div aria-live="polite" className="sr-only">{said}</div>
      {said && (
        <p data-testid="step-said" className="rounded-card bg-tone-success-bg px-3 py-2 text-sm font-semibold text-tone-success">
          {said}
        </p>
      )}
      {!trip.acknowledgedAt ? (
        <Card className="border-brand bg-brand-soft p-3">
          <p className="text-sm font-semibold">Tell your transporter you have seen this trip.</p>
          {ackError && (
            <p role="alert" className="mt-2 text-sm font-semibold text-tone-danger">
              {ackError}
            </p>
          )}
          <Button className="mt-2 min-h-[48px] w-full !text-base sm:w-auto sm:px-8" loading={busy} onClick={ack} data-testid="ack">
            Acknowledge
          </Button>
        </Card>
      ) : (
        <p data-testid="acked" className="text-sm text-ink-muted">
          You acknowledged this trip on {dateTimeIST(trip.acknowledgedAt)}.
        </p>
      )}
      <Card className="p-3 lg:p-4">
        <SectionLabel>Update this trip</SectionLabel>
        <TripSteps
          trip={trip}
          quiet={!trip.acknowledgedAt}
          onDone={async (s) => {
            setSaid(`${s}. Your transporter and the shipper are told.`);
            await reload();
          }}
        />
      </Card>
      <div className="grid gap-3 xl:grid-cols-2 xl:items-start">
        <TripDetail trip={trip} />
        <TripMoney tripId={trip.id} />
      </div>
    </div>
  );
}
