'use client';

import { TripsMaster } from '@/components/driver/TripsMaster';
import { PageTitle } from '@/components/driver/DriverParts';
import { Card, EmptyState } from '@/components/ui/Card';

/** Phone: the list, current trip first. Laptop: the list on the left, the picked trip opens on the right. */
export default function DriverTripsPage() {
  return (
    <>
      <PageTitle>My trips</PageTitle>
      <div className="lg:grid lg:grid-cols-[340px_minmax(0,1fr)] lg:items-start lg:gap-6">
        <TripsMaster />
        <Card className="hidden lg:block">
          <EmptyState title="Pick a trip">Choose a trip on the left to see where to go, update its steps and add expenses.</EmptyState>
        </Card>
      </div>
    </>
  );
}
