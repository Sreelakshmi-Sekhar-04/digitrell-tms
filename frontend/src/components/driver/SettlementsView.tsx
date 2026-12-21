'use client';

import Link from 'next/link';
import { Card, EmptyState, Skeleton } from '@/components/ui/Card';
import { Chip } from '@/components/ui/Chip';
import { useApi } from '@/hooks/useApi';
import { useIsMd } from '@/hooks/useMediaQuery';
import { DataTable, TD } from '@/components/driver/DriverParts';
import { balanceText, tripHref } from '@/utils/driver.utils';
import { dateShort } from '@/utils/date.utils';
import { rupees } from '@/utils/format.utils';
import type { DriverSettlementRow } from '@/types/driver.types';

const stateLine = (s: DriverSettlementRow) =>
  s.status === 'SETTLED' && s.settledAt
    ? `Settled ${dateShort(s.settledAt)}${s.paidBy ? ` by ${s.paidBy === 'UPI' ? 'UPI' : 'cash'}` : ''}`
    : s.deliveredAt
      ? `Delivered ${dateShort(s.deliveredAt)}`
      : 'Not delivered yet';

/** Each trip's account with your transporter: open ones first, then settled. */
export function SettlementsView() {
  const { data, loading, error } = useApi<{ settlements: DriverSettlementRow[] }>('/driver/settlements');
  const md = useIsMd();
  if (loading && !data) return <Skeleton lines={3} />;
  if (!data) return <p role="alert" className="text-sm text-tone-danger">{error}</p>;
  if (!data.settlements.length)
    return (
      <Card>
        <EmptyState title="No settlements yet">A trip's account opens when you get an advance, add an expense or deliver.</EmptyState>
      </Card>
    );
  if (md)
    return (
      <div data-testid="settlements">
        <DataTable label="Settlements" head={['Trip', 'Route', 'State', 'Pay', 'Advances', 'Expenses', 'Balance', 'Status']} right={[3, 4, 5, 6]}>
          {data.settlements.map((s) => (
            <tr key={s.id}>
              <td className={TD}><Link href={tripHref(s.tripId)} className="whitespace-nowrap font-display font-bold text-brand-dark hover:underline">{s.number}</Link></td>
              <td className={`${TD} font-semibold`}>{s.route}</td>
              <td className={`${TD} text-ink-muted`}>{stateLine(s)}</td>
              <td className={`${TD} text-right font-semibold`}>{rupees(s.allowance)}</td>
              <td className={`${TD} text-right`}>{rupees(s.advances)}</td>
              <td className={`${TD} text-right`}>{rupees(s.approvedExpenses)}</td>
              <td className={`${TD} text-right font-bold`}>{balanceText(s.balance, rupees)}</td>
              <td className={TD}><Chip tone={s.status === 'SETTLED' ? 'success' : 'action'}>{s.status === 'SETTLED' ? 'Settled' : 'Open'}</Chip></td>
            </tr>
          ))}
        </DataTable>
      </div>
    );
  return (
    <ul className="flex flex-col gap-2" data-testid="settlements">
      {data.settlements.map((s) => (
        <li key={s.id} className="rounded-card border border-line bg-white p-3">
          <div className="flex items-center justify-between gap-2">
            <Link href={tripHref(s.tripId)} className="font-display text-[15px] font-bold text-brand-dark">
              {s.number}
            </Link>
            <Chip tone={s.status === 'SETTLED' ? 'success' : 'action'}>{s.status === 'SETTLED' ? 'Settled' : 'Open'}</Chip>
          </div>
          <p className="text-sm font-semibold">{s.route}</p>
          <p className="text-xs text-ink-muted">{stateLine(s)}</p>
          <p className="mt-1 text-sm">
            Pay {rupees(s.allowance)} · Advances {rupees(s.advances)} · Expenses {rupees(s.approvedExpenses)}
          </p>
          <p className="text-sm font-bold">{balanceText(s.balance, rupees)}</p>
        </li>
      ))}
    </ul>
  );
}
