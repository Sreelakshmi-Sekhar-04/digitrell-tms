'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card, EmptyState, Skeleton } from '@/components/ui/Card';
import { Chip } from '@/components/ui/Chip';
import { useApi } from '@/hooks/useApi';
import { useIsMd } from '@/hooks/useMediaQuery';
import { DataTable, StatTile, TD } from '@/components/driver/DriverParts';
import { balanceText, monthLabel, shiftMonth, tripHref } from '@/utils/driver.utils';
import { dateShort, istDate } from '@/utils/date.utils';
import { rupees } from '@/utils/format.utils';
import type { Earnings } from '@/types/driver.types';

/** Earnings of one month: total, paid and pending, and each trip's pay, advances, approved expenses and balance. */
export function EarningsView() {
  const thisMonth = istDate().slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const { data, loading, error, reload } = useApi<Earnings>(`/driver/earnings?month=${month}`);
  const md = useIsMd();

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <Button variant="secondary" size="sm" aria-label="Previous month" onClick={() => setMonth(shiftMonth(month, -1))}>
          ←
        </Button>
        <h2 data-testid="earnings-month" className="text-[17px] font-bold">{monthLabel(month)}</h2>
        <Button variant="secondary" size="sm" aria-label="Next month" disabled={month >= thisMonth} onClick={() => setMonth(shiftMonth(month, 1))}>
          →
        </Button>
      </div>
      {loading && !data ? (
        <Skeleton lines={4} />
      ) : error && !data ? (
        <Card>
          <EmptyState title="Can't load your earnings" action={<Button variant="secondary" onClick={reload}>Try again</Button>}>
            {error}
          </EmptyState>
        </Card>
      ) : data ? (
        <>
          <div data-testid="earnings-totals">
            <div className="grid grid-cols-3 gap-2 lg:gap-4">
              <StatTile label="Earned" value={rupees(data.totals.earned)} />
              <StatTile label="Paid" value={rupees(data.totals.paid)} tone="text-tone-success" />
              <StatTile label="Pending" value={rupees(data.totals.pending)} tone="text-attention" />
            </div>
            <p className="mt-2 text-xs text-ink-muted">
              {data.totals.trips} trip(s) delivered. Pay is counted on delivery and is paid when your transporter settles the trip.
            </p>
            {data.awaitingApproval.count > 0 && (
              <p className="mt-2 rounded-lg bg-tone-action-bg px-3 py-2 text-sm text-tone-action">
                <Link href="/driver/expenses" className="font-semibold underline">
                  {data.awaitingApproval.count} expense(s) worth {rupees(data.awaitingApproval.amount)}
                </Link>{' '}
                are waiting for approval and are not counted yet.
              </p>
            )}
          </div>
          {data.trips.length === 0 ? (
            <Card>
              <EmptyState title="No delivered trips this month">Your pay appears here when a trip you drive is delivered.</EmptyState>
            </Card>
           ) : md ? (
            <DataTable label="Delivered trips this month" head={['Trip', 'Route', 'Delivered', 'Pay', 'Advances', 'Expenses', 'Balance', 'Status']} right={[3, 4, 5, 6]}>
              {data.trips.map((t) => (
                <tr key={t.tripId} data-testid="earnings-trip">
                  <td className={TD}><Link href={tripHref(t.tripId)} className="whitespace-nowrap font-display font-bold text-brand-dark underline-offset-2 hover:underline">{t.number}</Link></td>
                  <td className={`${TD} font-semibold`}>{t.pickupCity ?? '—'} → {t.dropCity ?? '—'}</td>
                  <td className={`${TD} text-ink-muted`}>{t.deliveredAt ? dateShort(t.deliveredAt) : ''}</td>
                  <td className={`${TD} text-right font-semibold`}>{rupees(t.allowance)}</td>
                  <td className={`${TD} text-right`}>{rupees(t.advances)}</td>
                  <td className={`${TD} text-right`}>{rupees(t.approvedExpenses)}</td>
                  <td className={`${TD} text-right font-bold`}>{balanceText(t.balance, rupees)}</td>
                  <td className={TD}><Chip tone={t.paid ? 'success' : 'action'}>{t.paid ? 'Paid' : 'Pending'}</Chip></td>
                </tr>
              ))}
            </DataTable>
          ) : (
            <ul className="flex flex-col gap-2">
              {data.trips.map((t) => (
                <li key={t.tripId} data-testid="earnings-trip" className="rounded-card border border-line bg-white p-3">
                  <div className="flex items-center justify-between gap-2">
                    <Link href={tripHref(t.tripId)} className="font-display text-[15px] font-bold text-brand-dark">
                      {t.number}
                    </Link>
                    <Chip tone={t.paid ? 'success' : 'action'}>{t.paid ? 'Paid' : 'Pending'}</Chip>
                  </div>
                  <p className="text-sm font-semibold">
                    {t.pickupCity ?? '—'} <span aria-hidden="true">→</span> {t.dropCity ?? '—'}
                  </p>
                  <p className="text-xs text-ink-muted">Delivered {t.deliveredAt ? dateShort(t.deliveredAt) : ''}</p>
                  <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
                    <dt className="text-ink-muted">Pay</dt>
                    <dd className="text-right font-semibold">{rupees(t.allowance)}</dd>
                    <dt className="text-ink-muted">Advances</dt>
                    <dd className="text-right font-semibold">{rupees(t.advances)}</dd>
                    <dt className="text-ink-muted">Approved expenses</dt>
                    <dd className="text-right font-semibold">{rupees(t.approvedExpenses)}</dd>
                    <dt className="font-semibold">Balance</dt>
                    <dd className="text-right font-bold">{balanceText(t.balance, rupees)}</dd>
                  </dl>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : null}
    </div>
  );
}
