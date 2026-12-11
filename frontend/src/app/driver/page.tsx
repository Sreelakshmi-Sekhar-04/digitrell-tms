'use client';

import Link from 'next/link';
import { useApi } from '@/hooks/useApi';
import type { DriverHome } from '@/types/driver.types';
import { DRIVER_STEP_UI } from '@/constants/driver.constants';
import { Card, EmptyState, Skeleton } from '@/components/ui/Card';
import { ErrorPanel } from '@/components/portal/PortalBits';
import { TripCard } from '@/components/driver/TripCard';

export default function DriverHomePage() {
  const { data, error, reload } = useApi<DriverHome>('/driver/home');
  if (error) return <ErrorPanel message={error} onRetry={reload} />;
  if (!data)
    return (
      <Card className="p-5">
        <Skeleton lines={5} />
      </Card>
    );
  const none = !data.active && !data.upcoming.length;
  return (
    <div className="flex flex-col gap-5">
      <h1 className="text-[22px] font-bold">Hello, {data.name}</h1>
      {data.pending.length > 0 && (
        <section aria-labelledby="todo-h" className="rounded-card border border-[#F2D3A8] bg-tone-action-bg p-4">
          <h2 id="todo-h" className="text-[16px] font-semibold">
            Needs your action
          </h2>
          <ul className="mt-2 flex flex-col gap-1">
            {data.pending.map((p) => (
              <li key={p.tripId}>
                <Link
                  href={`/driver/trips/${p.tripId}`}
                  className="flex min-h-[44px] items-center font-semibold text-brand-dark underline"
                >
                  {p.number}: {DRIVER_STEP_UI[p.step]?.button ?? DRIVER_STEP_UI[p.step]?.title ?? p.step}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      {none && (
        <Card>
          <EmptyState title="No trip assigned">When your office assigns you a trip, it will show here.</EmptyState>
        </Card>
      )}
      {data.active && (
        <section aria-labelledby="active-h" className="flex flex-col gap-2">
          <h2 id="active-h" className="text-[16px] font-semibold">
            Current trip
          </h2>
          <TripCard t={data.active} />
        </section>
      )}
      {data.upcoming.length > 0 && (
        <section aria-labelledby="up-h" className="flex flex-col gap-2">
          <h2 id="up-h" className="text-[16px] font-semibold">
            Upcoming ({data.upcoming.length})
          </h2>
          {data.upcoming.map((t) => (
            <TripCard key={t.id} t={t} />
          ))}
        </section>
      )}
    </div>
  );
}
