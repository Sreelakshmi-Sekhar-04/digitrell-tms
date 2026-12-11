'use client';

import { TripList } from '@/components/driver/TripList';

export default function DriverHistoryPage() {
  return (
    <TripList
      tab="history"
      title="Trip history"
      empty="Finished trips, and trips handed to another driver, show up here."
    />
  );
}
