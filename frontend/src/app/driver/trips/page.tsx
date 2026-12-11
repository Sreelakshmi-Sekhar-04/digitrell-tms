'use client';

import { TripList } from '@/components/driver/TripList';

export default function DriverTripsPage() {
  return <TripList tab="current" title="My trips" empty="Trips your office assigns to you show up here." />;
}
