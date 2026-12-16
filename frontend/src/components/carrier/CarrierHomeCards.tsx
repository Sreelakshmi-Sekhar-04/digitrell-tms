'use client';

import Link from 'next/link';
import { useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import { Chip } from '@/components/ui/Chip';
import { SectionCard } from '@/components/dashboard/HomeParts';
import { rupees } from '@/utils/format.utils';
import { ago } from '@/utils/date.utils';
import type { CarrierActiveRow, CarrierApproval } from '@/types/carrier.types';

const ROWS = 5;

const outlineBtn =
  'inline-flex min-h-[44px] items-center justify-center rounded-lg border border-line-strong bg-white px-3 text-[12.5px] font-semibold text-ink hover:bg-[#F1F5F4] sm:min-h-[36px]';

const when = (iso: string | null) =>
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

/**
 * Needs your OK: invoices and driver advances above the limit, top 5 in the order the API sends them. A row is
 * [ref] [summary] [amount] [waiting] [Approve, Review]. Rejecting needs a reason, so it stays on the approvals page.
 */
export function CarrierDecisions({
  items,
  count,
  onDecided,
}: {
  items: CarrierApproval[];
  count: number;
  onDecided: () => void;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const rows = items.slice(0, ROWS);

  const approve = async (a: CarrierApproval) => {
    setBusy(a.id);
    try {
      await api(`/carrier/approvals/${a.id}/approve`, { method: 'POST' });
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
      title="Needs your OK"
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
          <Link href="/carrier/approvals" className="inline-flex min-h-[44px] items-center gap-1 text-[13.5px] font-semibold text-brand-dark hover:underline">
            View all {count} decision{count === 1 ? '' : 's'}
            <span aria-hidden="true">→</span>
          </Link>
        ) : undefined
      }
    >
      {rows.length === 0 ? (
        <p className="px-4 py-5 text-[13.5px] text-ink-muted">
          <span className="font-semibold text-ink">All clear.</span> Invoices and driver advances above your limit appear here.
        </p>
      ) : (
        <ul className="divide-y divide-line-faint">
          {rows.map((a) => {
            const canApprove = a.kind === 'INVOICE' || (a.kind === 'DRIVER_ADVANCE' && !a.ownRequest);
            return (
              <li
                key={a.id}
                data-testid="approval-card"
                className="flex min-h-[56px] flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 md:grid md:grid-cols-[minmax(0,150px)_minmax(0,1fr)_88px_104px_auto]"
              >
                <span className="min-w-0 max-w-full truncate rounded bg-brand-tint px-1.5 py-0.5 text-[12px] font-semibold text-brand-dark md:justify-self-start" title={a.kindLabel}>
                  {a.ref}
                </span>
                <span className="min-w-0 flex-1 basis-[180px] truncate text-[14px] font-semibold md:basis-auto" title={`${a.summary} · ${a.reason}`}>
                  {a.summary}
                </span>
                <span className="tabular text-right text-[13.5px] font-semibold">{a.amount != null ? rupees(a.amount) : ''}</span>
                <span className="text-[12.5px] text-ink-muted">Waiting {ago(a.createdAt)}</span>
                <div className="ml-auto flex shrink-0 items-center justify-end gap-2">
                  <Button
                    size="sm"
                    onClick={() => approve(a)}
                    loading={busy === a.id}
                    disabled={!canApprove}
                    title={canApprove ? undefined : 'You gave this advance, so the owner or accounts must approve it'}
                  >
                    Approve
                  </Button>
                  <Link href="/carrier/approvals" className={outlineBtn}>
                    Review
                  </Link>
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

/**
 * Shipments that may not arrive on time: this carrier's own running trips the fixed health rule flags as delayed
 * or at risk, worst first, top 5. Status in plain words, one sentence from the row's own times, and the promised
 * time on the right (red when late). There is no carrier-side action endpoint, so every row just opens the shipment.
 */
export function CarrierExceptions({ trips, total }: { trips: CarrierActiveRow[]; total: number }) {
  const rows = trips.filter((t) => t.health === 'delayed' || t.health === 'at-risk').slice(0, ROWS);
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
            const late = t.health === 'delayed';
            const sentence = late
              ? t.promisedEta
                ? `Was due ${when(t.promisedEta)}.`
                : 'It is past its expected delivery time.'
              : t.eta && t.promisedEta
                ? `Now expected ${when(t.eta)}, promised ${when(t.promisedEta)}.`
                : 'The latest update puts it close to its promised time.';
            return (
              <li key={t.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 hover:bg-[#F6F9F8]">
                <Link href={`/carrier/shipments/${t.id}`} className="min-w-0 flex-1 basis-[240px] outline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="whitespace-nowrap text-[14px] font-bold">{t.number}</span>
                    <Chip tone={late ? 'danger' : 'action'}>{late ? 'Running late' : 'May run late'}</Chip>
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
                    Due {when(t.promisedEta)}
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
