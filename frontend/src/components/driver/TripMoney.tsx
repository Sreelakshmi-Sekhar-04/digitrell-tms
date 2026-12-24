'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card, Skeleton } from '@/components/ui/Card';
import { useApi } from '@/hooks/useApi';
import { ExpenseForm } from '@/components/driver/ExpenseForm';
import { ExpenseList } from '@/components/driver/ExpenseList';
import { balanceText } from '@/utils/driver.utils';
import { dateShort } from '@/utils/date.utils';
import { rupees } from '@/utils/format.utils';
import type { TripAccount } from '@/types/driver.types';

const Line = ({ label, value, strong }: { label: string; value: string; strong?: boolean }) => (
  <div className="flex justify-between gap-3 py-1.5 text-sm">
    <dt className="text-ink-muted">{label}</dt>
    <dd className={strong ? 'font-bold' : 'font-semibold'}>{value}</dd>
  </div>
);

/** This trip's pay and expenses, with the form to add an expense on the spot (camera for the receipt). */
export function TripMoney({ tripId }: { tripId: string }) {
  const { data, loading, error, reload } = useApi<TripAccount>(`/driver/trips/${tripId}/expenses`);
  const [adding, setAdding] = useState(false);
  if (loading && !data) return <Skeleton lines={3} />;
  if (!data)
    return (
      <Card className="p-3">
        <p role="alert" className="text-sm text-tone-danger">{error}</p>
      </Card>
    );
  const s = data.summary;
  return (
    <Card className="p-3" data-testid="trip-money">
      <h2 className="mb-1 text-[13px] font-bold uppercase tracking-wide text-ink-muted">Pay and expenses</h2>
      <dl className="border-b border-line-faint pb-1">
        <Line label="Your pay for this trip" value={s.allowanceFixed ? rupees(s.allowance) : 'Fixed when delivered'} />
        <Line label="Advances you got" value={rupees(s.advances)} />
        <Line label="Approved expenses" value={rupees(s.approvedExpenses)} />
        {s.allowanceFixed && <Line label="Balance" value={balanceText(s.balance, rupees)} strong />}
      </dl>
      {data.advances.length > 0 && (
        <ul className="mt-2 text-sm text-ink-soft">
          {data.advances.map((a) => (
            <li key={a.id}>
              {a.kind === 'REVERSAL' ? 'Returned' : 'Advance'} {rupees(a.amount)} · {a.purpose.toLowerCase()} · {a.mode === 'UPI' ? 'UPI' : 'cash'} · {dateShort(a.paidAt)}
            </li>
          ))}
        </ul>
      )}
      <div className="mt-3">
        <ExpenseList expenses={data.expenses} onChanged={reload} />
      </div>
      {!s.settled && (
        <div className="mt-3">
          {adding ? (
            <ExpenseForm
              tripId={tripId}
              onAdded={() => {
                setAdding(false);
                reload();
              }}
            />
          ) : (
            <Button variant="secondary" className="w-full" onClick={() => setAdding(true)} data-testid="add-expense">
              Add an expense
            </Button>
          )}
        </div>
      )}
      {s.settled && <p className="mt-3 text-sm text-ink-muted">This trip is settled, so no more expenses can be added.</p>}
    </Card>
  );
}
