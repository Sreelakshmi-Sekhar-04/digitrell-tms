'use client';

import { useCallback, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card, Skeleton } from '@/components/ui/Card';
import { useApi } from '@/hooks/useApi';
import { useIsLg, useIsMd } from '@/hooks/useMediaQuery';
import { ExpenseForm } from '@/components/driver/ExpenseForm';
import { ExpenseList } from '@/components/driver/ExpenseList';
import { BottomSheet, PageTitle, SectionLabel, StatTile } from '@/components/driver/DriverParts';
import { rupees } from '@/utils/format.utils';
import type { DriverExpense, DriverTripRow } from '@/types/driver.types';

/** Phone: tiles, a full-width "Add an expense" button (the form is a bottom sheet) and cards. Laptop: table with the form beside it. */
export default function DriverExpensesPage() {
  const list = useApi<{ expenses: DriverExpense[]; pendingTotal: number; approvedTotal: number }>('/driver/expenses');
  const trips = useApi<{ trips: DriverTripRow[] }>('/driver/trips');
  const [adding, setAdding] = useState(false);
  const lg = useIsLg();
  const md = useIsMd();
  const close = useCallback(() => setAdding(false), []);
  const choices = (trips.data?.trips ?? []).map((t) => ({ id: t.id, label: `${t.number}: ${t.pickupCity ?? '—'} to ${t.dropCity ?? '—'}` }));
  const form = (
    <ExpenseForm
      trips={choices}
      onAdded={() => {
        setAdding(false);
        list.reload();
      }}
    />
  );
  return (
    <>
      <PageTitle subtitle="Add what you paid on the road. Only expenses your transporter approves are counted.">Expenses</PageTitle>
      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start lg:gap-6">
        <div className="flex flex-col gap-3">
          {list.data && (
            <div className="grid grid-cols-2 gap-2 lg:gap-4">
              <StatTile label="Approved" value={rupees(list.data.approvedTotal)} tone="text-tone-success" />
              <StatTile label="Waiting for approval" value={rupees(list.data.pendingTotal)} tone="text-attention" />
            </div>
          )}
          {!lg && (
            <Button className="w-full" onClick={() => setAdding(true)} data-testid="add-expense">
              + Add an expense
            </Button>
          )}
          {list.loading && !list.data ? (
            <Skeleton lines={3} />
          ) : list.data ? (
            <ExpenseList expenses={list.data.expenses} showTrip table={md} onChanged={list.reload} />
          ) : (
            <Card className="p-4">
              <p role="alert" className="text-sm font-semibold text-tone-danger">{list.error}</p>
              <Button variant="secondary" className="mt-2" onClick={list.reload}>Try again</Button>
            </Card>
          )}
        </div>
        {lg && (
          <Card className="sticky top-8 p-4">
            <SectionLabel>Add an expense</SectionLabel>
            {form}
          </Card>
        )}
      </div>
      <BottomSheet open={adding && !lg} title="Add an expense" onClose={close}>
        {form}
      </BottomSheet>
    </>
  );
}
