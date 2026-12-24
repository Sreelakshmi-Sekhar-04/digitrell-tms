'use client';

import Link from 'next/link';
import { Card, EmptyState, Skeleton } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { TripStatusChip } from '@/components/ui/Chip';
import { dateShort, dateTimeIST } from '@/utils/date.utils';
import { tripHref } from '@/utils/driver.utils';
import type { DriverGroup, DriverTripRow } from '@/types/driver.types';

const SECTIONS: { group: DriverGroup; title: string }[] = [
  { group: 'current', title: 'Current trip' },
  { group: 'upcoming', title: 'Upcoming' },
  { group: 'recent', title: 'Recent' },
];

export function TripRow({ t, active, current }: { t: DriverTripRow; active?: boolean; current?: boolean }) {
  const when = t.reportingAt ? `Report ${dateTimeIST(t.reportingAt)}` : t.pickupDate ? `Pickup ${dateShort(t.pickupDate)}` : '';
  const look = active ? 'border-brand bg-brand-tint' : current ? 'border-brand bg-brand-soft ring-1 ring-brand' : 'border-line bg-white hover:border-brand';
  return (
    <li>
      <Link
        href={tripHref(t.id)}
        data-testid="driver-trip"
        aria-current={active ? 'page' : undefined}
        className={`block min-h-[44px] rounded-card border p-3.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand ${look}`}
      >
        <span className="flex items-center justify-between gap-2">
          <span className="font-display text-[15px] font-bold">{t.number}</span>
          <TripStatusChip status={t.status} />
        </span>
        <span className="mt-1.5 block break-words text-base font-semibold">
          {t.pickupCity ?? '—'} <span aria-hidden="true" className="text-brand">→</span>
          <span className="sr-only">to</span> {t.dropCity ?? '—'}
        </span>
        <span className="mt-0.5 block break-words text-xs text-ink-muted">{[when, t.truckNumber].filter(Boolean).join(' · ')}</span>
      </Link>
    </li>
  );
}

/** My trips: the current trip first, then upcoming, then recent. */
export function TripList({ trips, loading, error, onRetry, activeId }: { trips: DriverTripRow[] | null; loading: boolean; error: string | null; onRetry: () => void; activeId?: string }) {
  if (loading && !trips) return <Skeleton lines={4} />;
  if (error && !trips)
    return (
      <Card>
        <EmptyState
          title="Can't load your trips"
          action={
            <Button variant="secondary" onClick={onRetry}>
              Try again
            </Button>
          }
        >
          <span role="alert">{error}</span>
        </EmptyState>
      </Card>
    );
  if (!trips || trips.length === 0)
    return (
      <Card data-testid="driver-empty">
        <EmptyState title="No trips yet">When your transporter assigns you a trip, it shows up here and you get a notice.</EmptyState>
      </Card>
    );
  return (
    <div className="flex flex-col gap-5">
      {SECTIONS.map(({ group, title }) => {
        const rows = trips.filter((t) => t.group === group);
        if (rows.length === 0) return null;
        return (
          <section key={group} aria-labelledby={`g-${group}`} data-testid={`group-${group}`}>
            <h2 id={`g-${group}`} className="mb-2 text-[13px] font-bold uppercase tracking-wide text-ink-muted">
              {title}
            </h2>
            <ul className="flex flex-col gap-2">
              {rows.map((t) => (
                <TripRow key={t.id} t={t} active={t.id === activeId} current={group === 'current'} />
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
