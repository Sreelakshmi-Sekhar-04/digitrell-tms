'use client';

import Link from 'next/link';
import { Fragment, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/hooks/useApi';
import { rupees } from '@/utils/format.utils';
import { ago } from '@/utils/date.utils';
import { Button, LinkButton } from '@/components/ui/Button';
import { Banner } from '@/components/ui/Banner';
import { BulkApprove, hasFailedCheck } from '@/components/trips/BulkApprove';
import { Chip } from '@/components/ui/Chip';
import { Card, EmptyState, PageHeader, Skeleton } from '@/components/ui/Card';
import { TextField } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import { DataTable, nowrap, num, td } from '@/components/masters/Table';
import type { ApprovalItem } from '@/types/approval.types';

export default function ApprovalsPage() {
  const { user } = useAuth();
  const toast = useToast();
  const res = useApi<{ approvals: ApprovalItem[] }>('/approvals');
  const [busy, setBusy] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState('');
  const limit = user?.approvalLimit ?? null;
  const [picked, setPicked] = useState<Set<string>>(new Set());

  // A claim is approved by the Head – Logistics (no amount limit); everything else by approval limit.
  const isHead = user?.role === 'LOGISTICS_HEAD';
  const blocked = (a: ApprovalItem) => (a.kind === 'CLAIM' ? !isHead : limit == null || a.amount > limit);
  const why = (a: ApprovalItem) =>
    !blocked(a)
      ? undefined
      : a.kind === 'CLAIM'
        ? 'Only the Head – Logistics approves claims'
        : limit == null
          ? "Your role can't approve"
          : `Above your limit of ${rupees(limit)}`;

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
  const selectable = items.filter((a) => !blocked(a));
  // "Select all" leaves out invoices with a failed check: those are ticked one by one, on purpose.
  const clean = selectable.filter((a) => !hasFailedCheck(a));
  const flagged = selectable.length - clean.length;
  const chosen = selectable.filter((a) => picked.has(a.id));
  const toggle = (id: string) =>
    setPicked((p) => {
      const next = new Set(p);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const box = 'h-4 w-4 accent-brand disabled:cursor-not-allowed disabled:opacity-40';

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Approvals"
        subtitle="Carriers that accepted a shipment at your contract rate, invoices to pay and fixes that cost money. Nothing is awarded or paid until you approve."
      />
      {limit == null && (
        <Banner tone="info">
          Your role can see approvals but not decide them. Your logistics head and approvers decide them here.
        </Banner>
      )}
      <Card>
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
          <EmptyState
            title="You're all caught up"
            action={
              <LinkButton href="/shipments" variant="secondary">
                See shipments
              </LinkButton>
            }
          >
            When a carrier accepts a shipment at its contract rate, it waits here for your approval.
          </EmptyState>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line px-3 py-2">
              <label className="inline-flex min-h-[30px] items-center gap-2 text-sm font-medium touch:min-h-[44px]">
                <input
                  type="checkbox"
                  className={box}
                  disabled={!clean.length}
                  checked={!!clean.length && clean.every((a) => picked.has(a.id))}
                  ref={(el) => {
                    if (el) el.indeterminate = chosen.length > 0 && !clean.every((a) => picked.has(a.id));
                  }}
                  onChange={(e) => setPicked(new Set(e.target.checked ? [...chosen, ...clean].map((a) => a.id) : []))}
                />
                Select all
              </label>
              <span role="status" className="text-xs text-ink-muted">
                {items.length} waiting
                {selectable.length < items.length && limit != null ? ` · ${items.length - selectable.length} you can't approve` : ''}
                {flagged > 0 ? ` · ${flagged} with a failed check, select ${flagged === 1 ? 'it' : 'them'} by hand` : ''}
              </span>
              <div className="ml-auto">
                <BulkApprove items={chosen} onDone={() => { setPicked(new Set()); refresh(); }} />
              </div>
            </div>
            <DataTable
              label="Approvals"
              cards="compact"
              headers={[
                { label: 'Select', srOnly: true, width: 36 },
                'Type',
                'Shipment',
                'Recommendation and reason',
                { label: 'Amount', align: 'right' },
                'Waiting',
                { label: 'Decision', align: 'right' },
              ]}
            >
              {items.map((a) => (
                <Fragment key={a.id}>
                  <tr>
                    <td data-slot="lead" className={td}>
                      <label className="inline-flex items-center gap-2 touch:min-h-[44px]" title={why(a)}>
                        <input
                          type="checkbox"
                          className={box}
                          aria-label={`Select ${a.ref}`}
                          disabled={blocked(a)}
                          checked={!blocked(a) && picked.has(a.id)}
                          onChange={() => toggle(a.id)}
                        />
                      </label>
                    </td>
                    <td data-slot="status" data-label="Type" className={`${td} ${nowrap}`}>
                      <Chip
                        tone={
                          a.kind === 'PAYMENT' || a.kind === 'CLAIM' ? 'billing' : a.kind === 'EXCEPTION' ? 'danger' : 'action'
                        }
                      >
                        {a.kindLabel}
                      </Chip>
                    </td>
                    <td data-slot="title" data-label="Shipment" className={`${td} ${nowrap} font-semibold`}>
                      <Link href={`/shipments/${a.tripId}`} className="inline-flex items-center hover:text-brand-dark hover:underline touch:min-h-[44px]">
                        {a.ref}
                      </Link>
                    </td>
                    <td data-slot="main" className={`${td} md:w-full`}>
                      <div>
                        <div className="font-medium">{a.summary}</div>
                        <div className="text-xs text-ink-muted">{a.reason}</div>
                      </div>
                    </td>
                    <td data-slot="fact" data-label="Amount" className={`${td} ${num} font-semibold`}>
                      {rupees(a.amount)}
                    </td>
                    <td data-slot="fact" data-label="Waiting" className={`${td} ${nowrap} text-ink-muted`}>
                      {ago(a.createdAt)}
                    </td>
                    <td data-slot="actions" className={`${td} ${nowrap} text-right`}>
                      <div className="inline-flex gap-1.5">
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => approve(a)}
                          loading={busy === a.id}
                          disabled={blocked(a)}
                          title={why(a)}
                        >
                          Approve
                        </Button>
                        <LinkButton href={`/shipments/${a.tripId}`} size="sm" variant="ghost">
                          Open
                        </LinkButton>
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
                      <td colSpan={7} className="border-b border-line-faint bg-brand-soft px-3 py-3">
                        <div className="flex w-full flex-wrap items-end gap-2 text-left">
                          <div className="min-w-[240px] flex-1">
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
                              placeholder={a.kind === 'PAYMENT' ? 'e.g. Detention not agreed' : 'e.g. All quotes above budget'}
                            />
                          </div>
                          <Button variant="danger" onClick={() => reject(a)} loading={busy === a.id}>
                            {a.kind === 'PAYMENT' ? 'Send query' : a.kind === 'EXCEPTION' ? 'Reject fix' : 'Reject and ask again'}
                          </Button>
                          <Button variant="ghost" onClick={() => setRejecting(null)}>
                            Cancel
                          </Button>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </DataTable>
          </>
        )}
      </Card>
    </div>
  );
}
