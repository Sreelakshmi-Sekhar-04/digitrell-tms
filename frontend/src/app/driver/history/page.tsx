'use client';

import { useApi } from '@/hooks/useApi';
import { Card, Skeleton } from '@/components/ui/Card';
import { DriverTripList } from '@/components/driver/DriverTripList';
import type { DriverTripCard } from '@/types/field.types';

/** Trip history: completed and cancelled trips. */
export default function DriverHistory() {
  const list = useApi<{ trips: DriverTripCard[] }>('/driver/trips?scope=history');
  return (
    <>
      <h1 className="text-xl font-bold">Trip history</h1>
      {list.loading && !list.data ? (
        <Card className="p-4">
          <Skeleton />
        </Card>
      ) : (
        <DriverTripList trips={list.data?.trips ?? []} empty="No finished trips yet" label="Trip history" />
      )}
    </>
  );
}
