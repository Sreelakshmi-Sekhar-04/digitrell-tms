'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { useToast } from '@/components/ui/Toast';
import { useOneAtATime } from '@/hooks/useDriverTrip';
import { EXPENSE_STATUS_UI, EXPENSE_TYPE_LABEL } from '@/constants/driver.constants';
import { withdrawExpense } from '@/utils/driver.api';
import { dateShort } from '@/utils/date.utils';
import { rupees } from '@/utils/format.utils';
import { DataTable, TD } from '@/components/driver/DriverParts';
import { ReceiptLink } from '@/components/driver/ReceiptLink';
import type { DriverExpense } from '@/types/driver.types';

/** The driver's expenses: status, receipt, and Withdraw while one still waits for the transporter. */
export function ExpenseList({ expenses, showTrip, onChanged, table }: { expenses: DriverExpense[]; showTrip?: boolean; onChanged: () => void; table?: boolean }) {
  const toast = useToast();
  const { busy, run } = useOneAtATime();
  const [error, setError] = useState('');
  const withdraw = async (id: string) => {
    const msg = await run(() => withdrawExpense(id));
    setError(msg);
    if (!msg) {
      toast({ tone: 'success', title: 'Expense withdrawn.' });
      onChanged();
    }
  };
  if (!expenses.length)
    return (
      <div className="rounded-card border border-dashed border-line-strong bg-white px-4 py-8 text-center">
        <p className="font-semibold">No expenses yet</p>
        <p className="mt-1 text-sm text-ink-muted">Diesel, toll, food and repairs you pay on the road go here with a photo of the receipt.</p>
      </div>
    );
  if (table)
    return (
      <div className="flex flex-col gap-2">
        {error && <p role="alert" className="text-sm font-semibold text-tone-danger">{error}</p>}
        <DataTable label="Your expenses" head={['Date', 'Trip', 'What for', 'Amount', 'Status', 'Receipt']} right={[3]}>
          {expenses.map((e) => {
            const ui = EXPENSE_STATUS_UI[e.status];
            return (
              <tr key={e.id} data-testid="expense-row">
                <td className={`${TD} whitespace-nowrap text-ink-muted`}>{dateShort(e.createdAt)}</td>
                <td className={`${TD} whitespace-nowrap font-display font-bold`}>{e.tripNumber ?? '—'}</td>
                <td className={TD}>
                  <div className="font-semibold">{EXPENSE_TYPE_LABEL[e.type] ?? e.type}</div>
                  {e.note && <div className="max-w-[220px] break-words text-xs text-ink-muted">{e.note}</div>}
                  {e.addedBy === 'CARRIER' && <div className="text-xs text-ink-muted">Added by your transporter</div>}
                  {e.status === 'REJECTED' && e.rejectReason && <div className="text-xs font-semibold text-tone-danger">Reason: {e.rejectReason}</div>}
                </td>
                <td className={`${TD} text-right font-semibold`}>{rupees(e.amount)}</td>
                <td className={TD}><Chip tone={ui.tone}>{ui.label}</Chip></td>
                <td className={TD}>
                  <div className="flex flex-wrap items-center gap-2">
                    {e.hasReceipt && <ReceiptLink path={`/driver/expenses/${e.id}/receipt`} />}
                    {e.status === 'PENDING' && <Button size="sm" variant="danger" loading={busy} onClick={() => withdraw(e.id)}>Withdraw</Button>}
                  </div>
                </td>
              </tr>
            );
          })}
        </DataTable>
      </div>
    );
  return (
    <ul className="flex flex-col gap-2">
      {error && (
        <li role="alert" className="text-sm font-semibold text-tone-danger">
          {error}
        </li>
      )}
      {expenses.map((e) => {
        const ui = EXPENSE_STATUS_UI[e.status];
        return (
          <li key={e.id} data-testid="expense-row" className="rounded-card border border-line bg-white p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[15px] font-bold">
                {EXPENSE_TYPE_LABEL[e.type] ?? e.type} · {rupees(e.amount)}
              </span>
              <Chip tone={ui.tone}>{ui.label}</Chip>
            </div>
            <p className="mt-0.5 text-xs text-ink-muted">
              {[showTrip ? e.tripNumber : null, dateShort(e.createdAt), e.addedBy === 'CARRIER' ? 'Added by your transporter' : null].filter(Boolean).join(' · ')}
            </p>
            {e.note && <p className="mt-1 break-words text-sm text-ink-soft">{e.note}</p>}
            {e.status === 'REJECTED' && e.rejectReason && <p className="mt-1 text-sm font-semibold text-tone-danger">Reason: {e.rejectReason}</p>}
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {e.hasReceipt && <ReceiptLink path={`/driver/expenses/${e.id}/receipt`} />}
              {e.status === 'PENDING' && (
                <Button size="sm" variant="danger" loading={busy} onClick={() => withdraw(e.id)}>
                  Withdraw
                </Button>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
