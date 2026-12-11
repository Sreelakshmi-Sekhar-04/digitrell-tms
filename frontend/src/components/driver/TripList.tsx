'use client';

import { useApi } from '@/hooks/useApi';
import type { DriverTripRow } from '@/types/driver.types';
import { Card, EmptyState, Skeleton } from '@/components/ui/Card';
import { ErrorPanel } from '@/components/portal/PortalBits';
import { TripCard } from './TripCard';

/** A list of trips for one tab (current or history) with loading, empty and error states. */
export function TripList({ tab, title, empty }: { tab: 'current' | 'history'; title: string; empty: string }) {
  const { data, error, reload } = useApi<{ trips: DriverTripRow[] }>(`/driver/trips?tab=${tab}`);
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-[22px] font-bold">{title}</h1>
      {error ? (
        <ErrorPanel message={error} onRetry={reload} />
      ) : !data ? (
        <Card className="p-5">
          <Skeleton lines={4} />
        </Card>
      ) : !data.trips.length ? (
        <Card>
          <EmptyState title="No trips here">{empty}</EmptyState>
        </Card>
      ) : (
        <ul className="flex flex-col gap-3">
          {data.trips.map((t) => (
            <li key={t.id}>
              <TripCard t={t} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
