'use client';

import { useApi } from '@/hooks/useApi';
import { TripList } from '@/components/driver/TripList';
import type { DriverTripRow } from '@/types/driver.types';

/** The driver's trip list as it loads itself: the left column of the laptop layout. */
export function TripsMaster({ activeId }: { activeId?: string }) {
  const { data, error, loading, reload } = useApi<{ trips: DriverTripRow[] }>('/driver/trips');
  return <TripList trips={data?.trips ?? null} loading={loading} error={error} onRetry={reload} activeId={activeId} />;
}
