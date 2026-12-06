'use client';

import Link from 'next/link';
import { Fragment, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/hooks/useApi';
import { rupees } from '@/utils/format.utils';
import { ago } from '@/utils/date.utils';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { Card, EmptyState, PageHeader, Skeleton } from '@/components/ui/Card';
import { TextField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import { DataTable, td } from '@/components/masters/Table';
import type { ApprovalItem } from '@/types/approval.types';

export default function ApprovalsPage() {
  const { user } = useAuth();
  const router = useRouter();
  const toast = useToast();
  const res = useApi<{ approvals: ApprovalItem[] }>('/approvals');
  const [busy, setBusy] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState('');
  const limit = user?.approvalLimit ?? null;

  const refresh = () => {
    res.reload();
    window.dispatchEvent(new Event('dtms:approvals-changed'));
  };

  const approve = async (a: ApprovalItem) => {
    setBusy(a.id);
    try {
      await api(`/approvals/${a.id}/approve`, { method: 'POST' });
      if (a.kind === 'EXCEPTION')
        toast({
          tone: 'success',
          title: `${a.ref}: fix approved.`,
          text: 'The carrier goes ahead; you get the new ETA.',
        });
      else if (a.kind === 'CLAIM')
        toast({ tone: 'success', title: `Claim ${a.ref} approved.`, text: 'It has been sent to the carrier.' });
      else if (a.kind === 'PAYMENT')
        toast({
          tone: 'success',
          title: `Invoice ${a.ref} approved.`,
          text: 'Record the payment on the shipment when it is done.',
        });
      else toast({ tone: 'success', title: `${a.ref} awarded.`, text: 'The carrier assigns a truck next.' });
    } catch (err) {
      toast({ tone: 'error', title: err instanceof ApiError ? err.body.message : 'Could not approve.' });
    } finally {
      setBusy(null);
      refresh();
    }
  };

  const reject = async (a: ApprovalItem) => {
    if (!reason.trim()) return setReasonError('Say why. It is logged with the shipment.');
    setBusy(a.id);
    try {
      await api(`/approvals/${a.id}/reject`, { method: 'POST', json: { reason } });
      if (a.kind === 'EXCEPTION')
        toast({ tone: 'success', title: `${a.ref}: fix rejected.`, text: 'The carrier is asked for another option.' });
      else if (a.kind === 'CLAIM')
        toast({ tone: 'success', title: `Claim ${a.ref} not approved.`, text: 'It is not sent to the carrier.' });
      else if (a.kind === 'PAYMENT')
        toast({
          tone: 'success',
          title: `Invoice ${a.ref} queried.`,
          text: 'The carrier is asked for a corrected invoice.',
        });
      else if (a.kind === 'AWARD')
        toast({ tone: 'success', title: `${a.ref}: award not approved.`, text: 'The shipment stays open; choose another quote.' });
      else
        toast({ tone: 'success', title: `${a.ref}: not approved.`, text: 'The shipment is offered to the next carrier.' });
      setRejecting(null);
      setReason('');
    } catch (err) {
      setReasonError(err instanceof ApiError ? (err.body.fields?.reason ?? err.body.message) : 'Could not reject.');
    } finally {
      setBusy(null);
      refresh();
    }
  };

  const items = res.data?.approvals ?? [];
  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Approvals"
        subtitle="Carriers that accepted a shipment at your contract rate, invoices to pay and fixes that cost money. Nothing is awarded or paid until you approve."
      />
      {limit == null && (
        <p className="rounded-xl bg-tone-progress-bg px-4 py-3 text-sm text-[#0B3F60]">
          Your role can see approvals but not decide them. Your logistics head and approvers decide them here.
        </p>
      )}
      <Card className="overflow-hidden">
        {res.loading && !res.data ? (
          <div className="p-5">
            <Skeleton />
          </div>
        ) : res.error ? (
          <EmptyState
            title="Couldn't load approvals"
            action={
              <Button variant="secondary" onClick={res.reload}>
                Try again
              </Button>
            }
          >
            {res.error}
          </EmptyState>
        ) : items.length === 0 ? (
          <EmptyState title="You're all caught up">
            When a carrier accepts a shipment at its contract rate, it waits here for your approval.
          </EmptyState>
        ) : (
          <DataTable
            label="Approvals"
            headers={['Type', 'Shipment', 'Recommendation and reason', 'Amount', 'Waiting', 'Decision']}
          >
            {items.map((a) => {
              // A claim is approved by the Head – Logistics (no amount limit); everything else by approval limit.
              const isHead = user?.role === 'LOGISTICS_HEAD';
              const overLimit = a.kind === 'CLAIM' ? !isHead : limit == null || a.amount > limit;
              return (
                <Fragment key={a.id}>
                  <tr>
                    <td className={td}>
                      <Chip
                        tone={
                          a.kind === 'PAYMENT' || a.kind === 'CLAIM'
                            ? 'billing'
                            : a.kind === 'EXCEPTION'
                              ? 'danger'
                              : 'action'
                        }
                      >
                        {a.kindLabel}
                      </Chip>
                    </td>
                    <td className={`${td} font-semibold`}>
                      <Link href={`/shipments/${a.tripId}`} className="hover:underline">
                        {a.ref}
                      </Link>
                    </td>
                    <td className={td}>
                      <div className="font-semibold">{a.summary}</div>
                      <div className="text-[13px] text-ink-muted">{a.reason}</div>
                    </td>
                    <td className={`${td} tabular whitespace-nowrap text-right font-bold`}>{rupees(a.amount)}</td>
                    <td className={`${td} whitespace-nowrap text-ink-muted`}>{ago(a.createdAt)}</td>
                    <td className={`${td} text-right`}>
                      <div className="inline-flex gap-1.5">
                        <Button
                          size="sm"
                          onClick={() => approve(a)}
                          loading={busy === a.id}
                          disabled={overLimit}
                          title={
                            overLimit
                              ? a.kind === 'CLAIM'
                                ? 'Only the Head – Logistics approves claims'
                                : limit == null
                                  ? "Your role can't approve"
                                  : `Above your limit of ${rupees(limit)}`
                              : undefined
                          }
                        >
                          Approve
                        </Button>
                        <Button size="sm" variant="secondary" onClick={() => router.push(`/shipments/${a.tripId}`)}>
                          Change
                        </Button>
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={() => {
                            setRejecting(a.id);
                            setReason('');
                            setReasonError('');
                          }}
                          disabled={a.kind === 'CLAIM' ? !isHead : limit == null}
                        >
                          {a.kind === 'PAYMENT' ? 'Query' : a.kind === 'EXCEPTION' ? 'Reject fix' : 'Reject'}
                        </Button>
                      </div>
                    </td>
                  </tr>
                  {rejecting === a.id && (
                    <tr>
                      <td colSpan={6} className="border-b border-line-faint bg-brand-soft px-3.5 py-3">
                        <div className="flex flex-wrap items-end gap-2.5">
                          <div className="min-w-[260px] flex-1">
                            <TextField
                              label={
                                a.kind === 'CLAIM'
                                  ? `Why not send claim ${a.ref} to the carrier?`
                                  : a.kind === 'PAYMENT'
                                    ? `What is wrong with invoice ${a.ref}?`
                                    : a.kind === 'EXCEPTION'
                                      ? `Why reject the fix for ${a.ref}?`
                                      : `Why not approve the carrier for ${a.ref}?`
                              }
                              required
                              value={reason}
                              onChange={(e) => {
                                setReason(e.target.value);
                                setReasonError('');
                              }}
                              error={reasonError}
                              placeholder={
                                a.kind === 'PAYMENT' ? 'e.g. Detention not agreed' : 'e.g. All quotes above budget'
                              }
                            />
                          </div>
                          <Button size="sm" variant="danger" onClick={() => reject(a)} loading={busy === a.id}>
                            {a.kind === 'PAYMENT'
                              ? 'Send query'
                              : a.kind === 'EXCEPTION'
                                ? 'Reject fix'
                                : 'Reject and ask again'}
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => setRejecting(null)}>
                            Cancel
                          </Button>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </DataTable>
        )}
      </Card>
    </div>
  );
}
