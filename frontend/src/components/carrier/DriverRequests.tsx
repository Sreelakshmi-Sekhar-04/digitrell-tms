'use client';

import { useState } from 'react';
import { api } from '@/lib/api';
import { formErrors, useApi } from '@/hooks/useApi';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { TextField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import { ReceiptLink } from '@/components/driver/ReceiptLink';
import { EXPENSE_TYPE_LABEL } from '@/constants/driver.constants';
import { dateShort } from '@/utils/date.utils';
import { prettyDate, rupees } from '@/utils/format.utils';
import type { ExpenseType } from '@/types/driver.types';

interface ExpenseReq {
  id: string;
  driverName: string;
  tripNumber: string;
  type: ExpenseType;
  amount: number;
  note: string | null;
  receiptUrl: string | null;
  createdAt: string;
}
interface LeaveReq {
  id: string;
  driverName: string;
  from: string;
  to: string;
  reason: string | null;
  clashingTrips: string[];
}

/** Approve or reject: a reason is needed to reject. `force` approves leave over assigned trips. */
function DecideRow({ url, summary, extra, onDone, approveLabel = 'Approve', allowForce }: { url: string; summary: React.ReactNode; extra?: React.ReactNode; onDone: () => void; approveLabel?: string; allowForce?: boolean }) {
  const toast = useToast();
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [needForce, setNeedForce] = useState(false);

  const decide = async (approve: boolean, force = false) => {
    setBusy(true);
    setError('');
    try {
      await api(url, { method: 'POST', json: { approve, reason: approve ? undefined : reason, force } });
      toast({ tone: 'success', title: approve ? 'Approved. The driver is told.' : 'Rejected. The driver is told.' });
      onDone();
    } catch (e) {
      const f = formErrors(e);
      setError(f.fields.reason ?? f.message);
      setNeedForce(!!allowForce && (e as { body?: { code?: string } }).body?.code === 'DRIVER_HAS_TRIPS');
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3" data-testid="driver-request">
      <div className="min-w-0 flex-1 basis-64">
      <div className="text-sm">{summary}</div>
      {extra && <div className="mt-1 text-sm">{extra}</div>}
      {error && <p role="alert" className="mt-1 text-sm font-semibold text-tone-danger">{error}</p>}
      </div>
      {rejecting ? (
        <div className="flex w-full max-w-md flex-col gap-2">
          <TextField label="Why are you rejecting it?" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} />
          <div className="flex gap-2">
            <Button variant="danger" loading={busy} onClick={() => decide(false)}>Reject</Button>
            <Button variant="ghost" onClick={() => setRejecting(false)}>Back</Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {needForce ? (
            <Button size="sm" variant="secondary" loading={busy} onClick={() => decide(true, true)}>Approve anyway</Button>
          ) : (
            <Button size="sm" variant="secondary" loading={busy} onClick={() => decide(true)}>{approveLabel}</Button>
          )}
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => setRejecting(true)}>Reject</Button>
        </div>
      )}
    </li>
  );
}

/** What drivers asked for in the app: expenses with receipts (owner or accounts) and leave (owner or traffic manager). */
export function DriverRequests() {
  const exp = useApi<{ expenses: ExpenseReq[] }>('/carrier/driver-expenses?status=PENDING');
  const leave = useApi<{ leaves: LeaveReq[] }>('/carrier/leaves?status=PENDING');
  const expenses = exp.data?.expenses ?? [];
  const leaves = leave.data?.leaves ?? [];
  if (!expenses.length && !leaves.length) return null;
  return (
    <Card data-testid="driver-requests">
      <h2 className="px-4 pt-3 text-base font-semibold">From your drivers</h2>
      {expenses.length > 0 && (
        <>
          <h3 className="mb-2 text-sm font-semibold uppercase tracking-wide text-ink-muted">Expenses to approve</h3>
          <ul className="divide-y divide-line-faint">
            {expenses.map((e) => (
              <DecideRow
                key={e.id}
                url={`/carrier/driver-expenses/${e.id}/decide`}
                onDone={exp.reload}
                summary={
                  <>
                    <b>{e.driverName}</b> on {e.tripNumber}: {EXPENSE_TYPE_LABEL[e.type] ?? e.type} <b>{rupees(e.amount)}</b>
                    <span className="text-ink-muted"> · {dateShort(e.createdAt)}</span>
                    {e.note && <span className="block text-ink-soft">{e.note}</span>}
                  </>
                }
                extra={e.receiptUrl ? <ReceiptLink path={e.receiptUrl} /> : <span className="text-ink-muted">No receipt</span>}
              />
            ))}
          </ul>
        </>
      )}
      {leaves.length > 0 && (
        <>
          <h3 className="mb-2 text-sm font-semibold uppercase tracking-wide text-ink-muted">Leave requests</h3>
          <ul className="divide-y divide-line-faint">
            {leaves.map((l) => (
              <DecideRow
                key={l.id}
                url={`/carrier/leaves/${l.id}/decide`}
                onDone={leave.reload}
                allowForce
                summary={
                  <>
                    <b>{l.driverName}</b>: {l.from === l.to ? prettyDate(l.from) : `${prettyDate(l.from)} to ${prettyDate(l.to)}`}
                    {l.reason && <span className="block text-ink-soft">{l.reason.replace(/^DEMO leave: /, '')}</span>}
                  </>
                }
                extra={l.clashingTrips.length ? <span className="font-semibold text-attention">Assigned to {l.clashingTrips.join(', ')} in those days.</span> : undefined}
              />
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}
