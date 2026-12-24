'use client';

import Link from 'next/link';
import { Card, EmptyState, Skeleton } from '@/components/ui/Card';
import { Chip } from '@/components/ui/Chip';
import { useApi } from '@/hooks/useApi';
import { useIsMd } from '@/hooks/useMediaQuery';
import { DataTable, StatTile, TD } from '@/components/driver/DriverParts';
import { tripHref } from '@/utils/driver.utils';
import { dateShort } from '@/utils/date.utils';
import { rupees } from '@/utils/format.utils';
import type { DriverHistory } from '@/types/driver.types';

/** Delivered trips of the last 90 days with the total pay. */
export function HistoryView() {
  const { data, loading, error } = useApi<DriverHistory>('/driver/history');
  const md = useIsMd();
  if (loading && !data) return <Skeleton lines={3} />;
  if (!data) return <p role="alert" className="text-sm text-tone-danger">{error}</p>;
  return (
    <div className="flex flex-col gap-3" data-testid="history">
      <div className="grid grid-cols-2 gap-2 lg:max-w-md lg:gap-4">
        <StatTile label="Trips, last 90 days" value={String(data.totals.trips)} />
        <StatTile label="Pay, last 90 days" value={rupees(data.totals.allowance)} />
      </div>
      {data.trips.length === 0 ? (
        <Card>
          <EmptyState title="No delivered trips yet">Trips you deliver in the last 90 days are listed here.</EmptyState>
        </Card>
      ) : md ? (
        <DataTable label="Delivered trips, last 90 days" head={['Trip', 'Route', 'Delivered', 'Pay', 'Status']} right={[3]}>
          {data.trips.map((t) => (
            <tr key={t.tripId}>
              <td className={TD}><Link href={tripHref(t.tripId)} className="whitespace-nowrap font-display font-bold text-brand-dark hover:underline">{t.number}</Link></td>
              <td className={`${TD} font-semibold`}>{t.pickupCity ?? '—'} → {t.dropCity ?? '—'}</td>
              <td className={`${TD} text-ink-muted`}>{t.deliveredAt ? dateShort(t.deliveredAt) : ''}</td>
              <td className={`${TD} text-right font-semibold`}>{rupees(t.allowance)}</td>
              <td className={TD}><Chip tone={t.paid ? 'success' : 'action'}>{t.paid ? 'Paid' : 'Pending'}</Chip></td>
            </tr>
          ))}
        </DataTable>
      ) : (
        <ul className="flex flex-col gap-2">
          {data.trips.map((t) => (
            <li key={t.tripId}>
              <Link href={tripHref(t.tripId)} className="block rounded-card border border-line bg-white p-3 hover:border-brand">
                <span className="flex items-center justify-between gap-2">
                  <span className="font-display text-[15px] font-bold">{t.number}</span>
                  <Chip tone={t.paid ? 'success' : 'action'}>{t.paid ? 'Paid' : 'Pending'}</Chip>
                </span>
                <span className="block text-sm font-semibold">
                  {t.pickupCity ?? '—'} → {t.dropCity ?? '—'}
                </span>
                <span className="block text-xs text-ink-muted">
                  Delivered {t.deliveredAt ? dateShort(t.deliveredAt) : ''} · Pay {rupees(t.allowance)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
