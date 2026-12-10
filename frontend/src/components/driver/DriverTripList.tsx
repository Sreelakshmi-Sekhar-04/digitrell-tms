'use client';

import Link from 'next/link';
import { Chip } from '@/components/ui/Chip';
import { Card, EmptyState } from '@/components/ui/Card';
import { dateShort, dateTimeIST } from '@/utils/date.utils';
import { FIELD_STATUS_TONE } from '@/constants/field.constants';
import type { DriverTripCard } from '@/types/field.types';

/** Trip cards of the driver app (Home, My trips, Trip history). */
export function DriverTripList({ trips, empty, label }: { trips: DriverTripCard[]; empty: string; label: string }) {
  if (!trips.length)
    return (
      <Card>
        <EmptyState title={empty} />
      </Card>
    );
  return (
    <ul aria-label={label} className="flex flex-col gap-3">
      {trips.map((t) => (
        <li key={t.id}>
          <Link href={`/driver/trips/${t.id}`} className="block rounded-card border border-line bg-white p-4 hover:border-brand">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold">{t.number}</span>
              <Chip tone={FIELD_STATUS_TONE[t.statusLabel] ?? 'neutral'}>{t.statusLabel}</Chip>
            </div>
            <p className="mt-1 text-sm">
              {t.pickup?.city ?? '—'} → {t.drop?.city ?? '—'}
            </p>
            <p className="text-xs text-ink-muted">
              {t.reportingAt ? `Report by ${dateTimeIST(t.reportingAt)}` : t.pickupDate ? `Pickup ${dateShort(t.pickupDate)}` : ''}
              {t.truckNumber ? ` · ${t.truckNumber}` : ''}
            </p>
            {t.nextAction && (
              <p className="mt-2 text-sm font-semibold text-attention">Next: {t.nextAction.label}</p>
            )}
          </Link>
        </li>
      ))}
    </ul>
  );
}
