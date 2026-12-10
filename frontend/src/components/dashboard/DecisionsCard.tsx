'use client';

import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/Button';
import { DecisionShell, outlineBtn } from '@/components/dashboard/DecisionShell';
import { IconTile, type GlyphName, type Tint } from '@/components/dashboard/Glyph';
import { rupees } from '@/utils/format.utils';
import { ago } from '@/utils/date.utils';
import type { DashboardApproval, DashboardData } from '@/types/dashboard.types';

interface Props {
  d: DashboardData;
  role: string | undefined;
  limit: number | null;
  busy: string | null;
  onApprove: (a: DashboardApproval) => void;
}

const KIND_LOOK: Record<string, { icon: GlyphName; tint: Tint; group: string }> = {
  PAYMENT: { icon: 'bank', tint: 'teal', group: 'Payment approval' },
  AWARD: { icon: 'gavel', tint: 'green', group: 'Award approval' },
  CLAIM: { icon: 'alert', tint: 'red', group: 'Claim approval' },
  EXCEPTION: { icon: 'alert', tint: 'orange', group: 'Exception decision' },
};

/** One collapsible group in the decisions card: icon, name, count pill, then its rows. */
export function DecisionGroup({
  id,
  icon,
  tint,
  title,
  count,
  children,
}: {
  id: string;
  icon: GlyphName;
  tint: Tint;
  title: string;
  count: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(true);
  return (
    <div className="border-t border-line-faint px-4 py-3 first:border-0">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls={id}
        className="flex min-h-[36px] w-full items-center gap-2.5 text-left"
      >
        <IconTile name={icon} tint={tint} box={30} size={16} />
        <span className="text-[15px] font-semibold">{title}</span>
        <span className="rounded-full bg-tone-action-bg px-2 py-0.5 text-[12px] font-semibold text-tone-action">
          {count}
        </span>
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          aria-hidden="true"
          className={`ml-auto text-ink-muted transition ${open ? '' : 'rotate-180'}`}
        >
          <path d="M6 15l6-6 6 6" />
        </svg>
      </button>
      {open && (
        <ul id={id} className="mt-2.5 flex flex-col gap-2">
          {children}
        </ul>
      )}
    </div>
  );
}

/**
 * What needs the signed-in user today, grouped: rate cards ending, each kind of approval, PODs to review.
 * Approve and Review act right here; See all opens Approvals.
 */
export function DecisionsCard({ d, role, limit, busy, onApprove }: Props) {
  const cards = d.rateCardAlerts ?? [];
  const kinds = [...new Set(d.approvals.map((a) => a.kind))];
  const empty = d.approvals.length === 0 && !cards.length && !d.month.podsPending;

  return (
    <section aria-labelledby="decisions-title" className="rounded-card border border-line bg-white">
      <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3.5">
        <h2 id="decisions-title" className="text-[17px] font-semibold">
          Needs your decision
        </h2>
        {d.approvalsCount > 0 && (
          <Link href="/approvals" className="text-[13.5px] font-semibold text-brand-dark hover:underline">
            See all ({d.approvalsCount})
          </Link>
        )}
      </div>

      {empty && (
        <p className="px-4 py-5 text-[13.5px] text-ink-muted">
          <span className="font-semibold text-ink">Nothing waiting for you.</span> New approvals arrive here.
        </p>
      )}

      {cards.length > 0 && (
        <DecisionGroup
          id="group-rate-cards"
          icon="document"
          tint="orange"
          title="Rate card expiry"
          count={`${cards.length} alert${cards.length === 1 ? '' : 's'}`}
        >
          {cards.map((r) => (
            <li key={r.carrierId}>
              <DecisionShell
                soft
                icon="document"
                tint="orange"
                kind="Rate card"
                title={`${r.carrier}'s rate card ends in ${r.daysToExpiry} day${r.daysToExpiry === 1 ? '' : 's'}`}
                sub={`Expires ${new Date(r.validTo).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}`}
                actions={
                  <Link href="/masters?tab=rate-cards" className={outlineBtn}>
                    Open rate cards
                  </Link>
                }
              />
            </li>
          ))}
        </DecisionGroup>
      )}

      {kinds.map((kind) => {
        const look = KIND_LOOK[kind] ?? { icon: 'document' as GlyphName, tint: 'orange' as Tint, group: 'Approval' };
        const rows = d.approvals.filter((a) => a.kind === kind);
        const total = d.approvalsByKind?.[kind] ?? rows.length;
        return (
          <DecisionGroup
            key={kind}
            id={`group-${kind}`}
            icon={look.icon}
            tint={look.tint}
            title={look.group}
            count={`${total} pending`}
          >
            {rows.map((a) => {
              const canApprove = a.kind === 'CLAIM' ? role === 'LOGISTICS_HEAD' : limit != null && a.amount <= limit;
              return (
                <li key={a.id}>
                  <DecisionShell
                    icon={look.icon}
                    tint={look.tint}
                    kind={
                      <span className="rounded bg-brand-tint px-1.5 py-0.5 normal-case tracking-normal text-brand-dark">
                        <span data-testid="approval-ref">{a.ref}</span>
                      </span>
                    }
                    title={a.summary}
                    sub={a.reason}
                    amount={rupees(a.amount)}
                    waiting={`Waiting ${ago(a.createdAt)}`}
                    actions={
                      <>
                        <Button
                          size="sm"
                          onClick={() => onApprove(a)}
                          loading={busy === a.id}
                          disabled={!canApprove}
                          title={
                            canApprove
                              ? undefined
                              : a.kind === 'CLAIM'
                                ? 'Only the Head – Logistics approves claims'
                                : limit == null
                                  ? "Your role can't approve"
                                  : `Above your limit of ${rupees(limit)}`
                          }
                        >
                          Approve
                        </Button>
                        <Link href={`/shipments/${a.tripId}`} className={outlineBtn}>
                          Review
                        </Link>
                      </>
                    }
                  />
                </li>
              );
            })}
          </DecisionGroup>
        );
      })}

      {d.month.podsPending > 0 && (
        <DecisionGroup
          id="group-pods"
          icon="document"
          tint="purple"
          title="POD review"
          count={`${d.month.podsPending} waiting`}
        >
          <li>
            <DecisionShell
              icon="document"
              tint="purple"
              kind="POD"
              title={`${d.month.podsPending} delivered shipment${d.month.podsPending === 1 ? ' is' : 's are'} waiting for POD review`}
              actions={
                <Link href="/shipments?tab=delivered" className={outlineBtn}>
                  Review PODs
                </Link>
              }
            />
          </li>
        </DecisionGroup>
      )}
    </section>
  );
}
