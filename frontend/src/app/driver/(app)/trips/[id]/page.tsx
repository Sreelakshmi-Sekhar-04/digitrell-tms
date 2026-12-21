'use client';

import { TripPanel } from '@/components/driver/TripPanel';
import { TripsMaster } from '@/components/driver/TripsMaster';
import { useIsLg } from '@/hooks/useMediaQuery';

/** Phone: the trip alone. Laptop: the trip list on the left (this trip highlighted) and the trip on the right. */
export default function DriverTripPage({ params }: { params: { id: string } }) {
  const lg = useIsLg();
  return (
    <div className="lg:grid lg:grid-cols-[340px_minmax(0,1fr)] lg:items-start lg:gap-6">
      {lg && (
        <aside aria-label="My trips" className="sticky top-8 max-h-[calc(100vh-4rem)] overflow-y-auto pr-1">
          <TripsMaster activeId={params.id} />
        </aside>
      )}
      <TripPanel id={params.id} />
    </div>
  );
}
