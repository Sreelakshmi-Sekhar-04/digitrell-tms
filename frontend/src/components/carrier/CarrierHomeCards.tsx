'use client';

import Link from 'next/link';
import { useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import { Chip } from '@/components/ui/Chip';
import { PriorityPill, SectionCard } from '@/components/dashboard/HomeParts';
import { rupees } from '@/utils/format.utils';
import { ago } from '@/utils/date.utils';
import type { CarrierAction, CarrierActiveRow } from '@/types/carrier.types';

const ROWS = 5;

const outlineBtn =
  'inline-flex min-h-[44px] items-center justify-center rounded-lg border border-line-strong bg-white px-3 text-[12.5px] font-semibold text-ink hover:bg-[#F1F5F4] sm:min-h-[36px]';

const when = (iso: string | null | undefined) =>
  iso
    ? new Date(iso).toLocaleString('en-IN', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
        timeZone: 'Asia/Kolkata',
      })
    : '';

const APPROVAL_KINDS = ['INVOICE', 'DRIVER_ADVANCE'];

/**
 * Needs your action: every to-do for this user in one list (quote requests, trucks to assign, PODs, invoices, claims,
 * approvals), urgent first, in the order the API sends them. A row is [ref+title] [detail] [amount] [button].
 * Approve shows only on approval rows. Rejecting needs a reason, so it stays on the approvals page.
 */
export function CarrierDecisions({
  items,
  count,
  onDecided,
}: {
  items: CarrierAction[];
  count: number;
  onDecided: () => void;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const rows = items.slice(0, ROWS);
  const onlyApprovals = rows.every((a) => APPROVAL_KINDS.includes(a.kind));

  const approve = async (a: CarrierAction) => {
    setBusy(a.id);
    try {
      await api(`/carrier/approvals/${a.approvalId}/approve`, { method: 'POST' });
      toast({
        tone: 'success',
        title: a.kind === 'DRIVER_ADVANCE' ? 'Approved. The advance now counts as paid.' : 'Approved. The invoice went to the shipper.',
      });
      onDecided();
    } catch (err) {
      toast({ tone: 'error', title: err instanceof ApiError ? err.body.message : 'Could not approve.' });
    } finally {
      setBusy(null);
    }
  };

  return (
    <SectionCard
      id="ok-title"
      title="Needs your action"
      subtitle="Waiting for you to act"
      link={
        count > 0 ? (
          <span className="rounded-full bg-tone-action-bg px-2.5 py-0.5 text-[12px] font-semibold text-tone-action">
            {count > rows.length ? `${rows.length} of ${count}` : count}
          </span>
        ) : undefined
      }
      footer={
        count > rows.length ? (
          <Link
            href={onlyApprovals ? '/carrier/approvals' : '/carrier/shipments?tab=action'}
            className="inline-flex min-h-[44px] items-center gap-1 text-[13.5px] font-semibold text-brand-dark hover:underline"
          >
            View all {count} action{count === 1 ? '' : 's'}
            <span aria-hidden="true">→</span>
          </Link>
        ) : undefined
      }
    >
      {rows.length === 0 ? (
        <p className="px-4 py-5 text-[13.5px] text-ink-muted">
          <span className="font-semibold text-ink">All clear.</span> New quote requests, trucks to assign, PODs and approvals appear here.
        </p>
      ) : (
        <ul className="divide-y divide-line-faint">
          {rows.map((a) => {
            const isApproval = a.approvalId != null;
            const canApprove = isApproval && !a.ownRequest;
            return (
              <li
                key={a.id}
                data-testid={isApproval ? 'approval-card' : 'action-row'}
                data-kind={a.kind}
                data-priority={a.priority}
                className="flex min-h-[56px] flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 md:grid md:grid-cols-[minmax(0,1fr)_88px_auto]"
              >
                <div className="min-w-0 flex-1 basis-[200px] md:basis-auto">
                  <span className="flex items-center gap-2">
                    <PriorityPill priority={a.priority} />
                    <span className="min-w-0 truncate text-[14px] font-semibold" title={a.title}>
                      {a.title}
                    </span>
                  </span>
                  <span className="block truncate text-[12.5px] text-ink-muted" title={a.detail}>
                    {a.detail}
                    {a.waitingSince && !a.dueAt ? ` · waiting ${ago(a.waitingSince)}` : ''}
                  </span>
                </div>
                <span className="tabular text-right text-[13.5px] font-semibold">{a.amount != null ? rupees(a.amount) : ''}</span>
                <div className="ml-auto flex shrink-0 items-center justify-end gap-2">
                  {isApproval ? (
                    <>
                      <Button
                        size="sm"
                        onClick={() => approve(a)}
                        loading={busy === a.id}
                        disabled={!canApprove}
                        title={canApprove ? undefined : 'You gave this advance, so the owner or accounts must approve it'}
                      >
                        Approve
                      </Button>
                      <Link href={a.href} className={outlineBtn}>
                        Review
                      </Link>
                    </>
                  ) : (
                    <Link href={a.href} className={outlineBtn}>
                      {a.cta}
                    </Link>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </SectionCard>
  );
}

/** Payments still owed by shippers: one row, from the existing unpaid totals. */
export function PaymentsToCollect({ amount, invoices, onRoad }: { amount: number; invoices: number; onRoad: number }) {
  return (
    <SectionCard id="payments-title" title="Payments to collect" subtitle="Invoices shippers have not paid yet">
      <div className="flex min-h-[56px] flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-2.5">
        <div className="min-w-0">
          <p className="text-[14px] font-semibold">
            {rupees(amount)} <span className="font-normal text-ink-muted">across {invoices} {invoices === 1 ? 'invoice' : 'invoices'}</span>
          </p>
          <p className="text-[12.5px] text-ink-muted">
            {onRoad} {onRoad === 1 ? 'shipment' : 'shipments'} on the road
          </p>
        </div>
        <Link href="/carrier/shipments?tab=delivered" className={outlineBtn}>
          View invoices
        </Link>
      </div>
    </SectionCard>
  );
}

/** The real cause, from the health rule's reasons (backend insights/trip-health.ts). */
function exceptionSentence(t: CarrierActiveRow): string {
  const by = t.promisedEta;
  if (t.health === 'delayed') return by ? `Was due ${when(by)}.` : 'It is past its expected delivery time.';
  if (t.eta && by && new Date(t.eta) > new Date(by)) return `Now expected ${when(t.eta)}, deliver by ${when(by)}.`;
  const has = (words: string) => !!t.reasons?.some((r) => r.includes(words));
  const stale =
    t.staleHours != null
      ? `No location update for ${t.staleHours} ${t.staleHours === 1 ? 'hour' : 'hours'}.`
      : 'No location update yet.';
  const causes = [
    has('on hold') && 'On hold after a reported problem.',
    has('no location update') && stale,
    has('within 6 hours') && 'Less than 6 hours left to the delivery time.',
  ].filter(Boolean);
  return causes.join(' ') || 'Open the shipment to check it.';
}

/**
 * Shipments that may not arrive on time: this carrier's own running trips the fixed health rule flags as delayed
 * or at risk, worst first, top 5. Status in plain words, one sentence from the row's own times, and the promised
 * time on the right (red when late). There is no carrier-side action endpoint, so every row just opens the shipment.
 */
export function CarrierExceptions({ trips, total }: { trips: CarrierActiveRow[]; total: number }) {
  const rows = trips.filter((t) => t.health === 'delayed' || t.health === 'at-risk' || t.pickupMissed).slice(0, ROWS);
  return (
    <SectionCard
      id="exceptions-title"
      title="Shipment exceptions"
      subtitle="Shipments that may not arrive on time"
      footer={
        total > 0 ? (
          <Link href="/carrier/shipments?tab=transit" className="inline-flex min-h-[44px] items-center gap-1 text-[13.5px] font-semibold text-brand-dark hover:underline">
            View all ({total})
            <span aria-hidden="true">→</span>
          </Link>
        ) : undefined
      }
    >
      {rows.length === 0 ? (
        <p className="px-4 py-5 text-[13.5px] text-ink-muted">All your running shipments are on track.</p>
      ) : (
        <ul className="divide-y divide-line-faint">
          {rows.map((t) => {
            const late = t.health === 'delayed' || t.pickupMissed;
            const held = t.status === 'ON_HOLD';
            const chip = t.pickupMissed ? 'Pickup missed' : t.health === 'delayed' ? 'Running late' : held ? 'On hold' : t.noTracking ? 'No tracking update' : 'May run late';
            const sentence = t.pickupMissed
              ? `Truck ${t.truckNumber ?? ''} was due at pickup ${when(t.pickupDueAt)}.`
              : exceptionSentence(t);
            return (
              <li key={t.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 hover:bg-[#F6F9F8]">
                <Link href={`/carrier/shipments/${t.id}`} className="min-w-0 flex-1 basis-[240px] outline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="whitespace-nowrap text-[14px] font-bold">{t.number}</span>
                    <Chip tone={late ? 'danger' : 'action'}>{chip}</Chip>
                  </span>
                  <span className="mt-1 block truncate text-[12.5px] text-ink-muted">
                    {t.origin ?? '?'} → {t.destination ?? '?'} · {t.shipper}
                  </span>
                  <span className="mt-1 block text-[13px] leading-snug text-ink-soft">{sentence}</span>
                  {t.shipperReason && (
                    <span className="mt-1 block text-[12.5px] leading-snug text-ink-soft">
                      Shipper: {t.shipperReason.text} · {ago(t.shipperReason.createdAt)} ago
                    </span>
                  )}
                </Link>
                {t.promisedEta && (
                  <span className={`tabular shrink-0 text-[13px] font-semibold ${late ? 'text-tone-danger' : 'text-tone-action'}`}>
                    Deliver by {when(t.promisedEta)}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </SectionCard>
  );
}
