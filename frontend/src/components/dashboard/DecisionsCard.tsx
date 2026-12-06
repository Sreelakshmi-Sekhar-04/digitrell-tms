import Link from 'next/link';
import { Button } from '@/components/ui/Button';
import { ClearRow, SectionHead } from '@/components/dashboard/Stat';
import { DecisionShell, outlineBtn } from '@/components/dashboard/DecisionShell';
import type { GlyphName, Tint } from '@/components/dashboard/Glyph';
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

const KIND_LOOK: Record<string, { icon: GlyphName; tint: Tint }> = {
  PAYMENT: { icon: 'bank', tint: 'teal' },
  AWARD: { icon: 'gavel', tint: 'green' },
  CLAIM: { icon: 'alert', tint: 'red' },
};

/** Approvals and rate-card renewals waiting for the signed-in user. */
export function DecisionsCard({ d, role, limit, busy, onApprove }: Props) {
  return (
    <section aria-labelledby="decisions-title" className="flex flex-col gap-2.5">
      <SectionHead
        id="decisions-title"
        title="Needs your decision"
        href={d.approvalsCount > 0 ? '/approvals' : undefined}
        linkLabel={`See all ${d.approvalsCount}`}
      />
      {d.approvals.length === 0 && !d.rateCardAlerts?.length && (
        <ClearRow title="Nothing waiting for you">New approvals arrive here.</ClearRow>
      )}
      {(d.rateCardAlerts ?? []).length > 0 && (
        <ul aria-label="Rate cards ending soon" className="flex flex-col gap-2">
          {(d.rateCardAlerts ?? []).map((r) => (
            <li key={r.carrierId}>
              <DecisionShell
                soft
                icon="document"
                tint="orange"
                kind="Rate card"
                title={`${r.carrier}'s rate card ends in ${r.daysToExpiry} day${r.daysToExpiry === 1 ? '' : 's'}: renew`}
                actions={
                  <Link href="/masters?tab=rate-cards" className={outlineBtn}>
                    Open rate cards
                  </Link>
                }
              />
            </li>
          ))}
        </ul>
      )}
      {d.approvals.length > 0 && (
        <ul className="flex flex-col gap-2">
          {d.approvals.map((a) => {
            const canApprove = a.kind === 'CLAIM' ? role === 'LOGISTICS_HEAD' : limit != null && a.amount <= limit;
            const look = KIND_LOOK[a.kind] ?? { icon: 'document' as GlyphName, tint: 'orange' as Tint };
            return (
              <li key={a.id}>
                <DecisionShell
                  icon={look.icon}
                  tint={look.tint}
                  kind={
                    <>
                      {a.kindLabel} · <span data-testid="approval-ref">{a.ref}</span>
                    </>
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
        </ul>
      )}
    </section>
  );
}
