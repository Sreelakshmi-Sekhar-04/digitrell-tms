'use client';

import { useApi } from '@/hooks/useApi';
import { Card, Skeleton } from '@/components/ui/Card';
import { DriverTripList } from '@/components/driver/DriverTripList';
import type { DriverTripCard } from '@/types/field.types';

/** My trips: every trip assigned to me that is not finished. */
export default function DriverTrips() {
  const list = useApi<{ trips: DriverTripCard[] }>('/driver/trips');
  return (
    <>
      <h1 className="text-xl font-bold">My trips</h1>
      {list.error && <Card className="p-4 text-sm text-tone-danger">{list.error}</Card>}
      {list.loading && !list.data ? (
        <Card className="p-4">
          <Skeleton />
        </Card>
      ) : (
        <DriverTripList trips={list.data?.trips ?? []} empty="No trips assigned to you" label="My trips" />
      )}
    </>
  );
}
