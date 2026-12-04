import Link from 'next/link';
import { Button } from '@/components/ui/Button';
import { Card, EmptyState } from '@/components/ui/Card';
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

/** Approvals and rate-card renewals waiting for the signed-in user. */
export function DecisionsCard({ d, role, limit, busy, onApprove }: Props) {
  return (
    <Card className="p-5">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-[17px] font-semibold">Needs your decision</h2>
        {d.approvalsCount > 0 && (
          <Link href="/approvals" className="text-[13px] font-semibold text-brand-dark hover:underline">
            See all {d.approvalsCount}
          </Link>
        )}
      </div>
      {d.approvals.length === 0 && !d.rateCardAlerts?.length && (
        <EmptyState title="Nothing waiting for you">New approvals arrive here.</EmptyState>
      )}
      {(d.rateCardAlerts ?? []).length > 0 && (
        <ul
          aria-label="Rate cards ending soon"
          className={`flex flex-col gap-2.5 ${d.approvals.length ? 'mb-2.5' : ''}`}
        >
          {(d.rateCardAlerts ?? []).map((r) => (
            <li
              key={r.carrierId}
              className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-line bg-tone-action-bg px-4 py-3.5"
            >
              <div>
                <div className="text-xs font-semibold uppercase tracking-wide text-tone-action">Rate card</div>
                <div className="mt-1 font-semibold">
                  {r.carrier}&apos;s rate card ends in {r.daysToExpiry} day{r.daysToExpiry === 1 ? '' : 's'}: renew
                </div>
              </div>
              <Link
                href="/masters?tab=rate-cards"
                className="inline-flex min-h-[36px] items-center rounded-lg border border-line-strong bg-white px-3 text-[13px] font-semibold hover:bg-[#F1F5F4]"
              >
                Open rate cards
              </Link>
            </li>
          ))}
        </ul>
      )}
      {d.approvals.length > 0 && (
        <ul className="flex flex-col gap-2.5">
          {d.approvals.map((a) => {
            const canApprove = a.kind === 'CLAIM' ? role === 'LOGISTICS_HEAD' : limit != null && a.amount <= limit;
            return (
              <li key={a.id} className="flex flex-col gap-2.5 rounded-xl border border-line px-4 py-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold uppercase tracking-wide text-tone-action">
                      {a.kindLabel} · <span data-testid="approval-ref">{a.ref}</span>
                    </div>
                    <div className="mt-1 font-semibold">{a.summary}</div>
                    <div className="mt-1 text-[13px] text-ink-muted">{a.reason}</div>
                  </div>
                  <div className="tabular whitespace-nowrap font-display text-[17px] font-bold">{rupees(a.amount)}</div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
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
                  <Link
                    href={`/shipments/${a.tripId}`}
                    className="inline-flex min-h-[36px] items-center rounded-lg border border-line-strong px-3 text-[13px] font-semibold hover:bg-[#F1F5F4]"
                  >
                    Review
                  </Link>
                  <span className="ml-auto text-xs text-ink-muted">waiting {ago(a.createdAt)}</span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
