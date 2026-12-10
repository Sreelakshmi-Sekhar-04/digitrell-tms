'use client';

import Link from 'next/link';
import { useApi } from '@/hooks/useApi';
import { useAuth } from '@/lib/auth';
import { istGreeting } from '@/utils/date.utils';
import { Card, Skeleton } from '@/components/ui/Card';
import { DriverTripList } from '@/components/driver/DriverTripList';
import type { DriverTripCard } from '@/types/field.types';

/** Driver Home: the trip to work on now, then what is pending. */
export default function DriverHome() {
  const { user } = useAuth();
  const list = useApi<{ trips: DriverTripCard[] }>('/driver/trips');
  const trips = list.data?.trips ?? [];
  const active = trips.filter((t) => ['IN_TRANSIT', 'READY_FOR_PICKUP', 'ON_HOLD', 'DELIVERED'].includes(t.status));
  const upcoming = trips.filter((t) => !active.includes(t));
  const pending = trips.filter((t) => t.nextAction).length;
  return (
    <>
      <div>
        <h1 className="text-xl font-bold">
          Good {istGreeting()}, {user?.name.split(' ')[0]}
        </h1>
        <p className="text-sm text-ink-muted">
          {list.loading ? 'Loading your trips…' : `${trips.length} assigned trip${trips.length === 1 ? '' : 's'}, ${pending} need${pending === 1 ? 's' : ''} your action.`}
        </p>
      </div>
      {list.error && <Card className="p-4 text-sm text-tone-danger">{list.error}</Card>}
      {list.loading && !list.data ? (
        <Card className="p-4">
          <Skeleton />
        </Card>
      ) : (
        <>
          <section aria-labelledby="active-h" className="flex flex-col gap-2">
            <h2 id="active-h" className="text-sm font-semibold uppercase tracking-wide text-ink-muted">Active</h2>
            <DriverTripList trips={active} empty="No trip on the road right now" label="Active trips" />
          </section>
          <section aria-labelledby="upcoming-h" className="flex flex-col gap-2">
            <h2 id="upcoming-h" className="text-sm font-semibold uppercase tracking-wide text-ink-muted">Assigned and upcoming</h2>
            <DriverTripList trips={upcoming} empty="No upcoming trips" label="Upcoming trips" />
          </section>
          <Link href="/driver/history" className="text-sm font-semibold text-brand-dark">
            See trip history
          </Link>
        </>
      )}
    </>
  );
}
