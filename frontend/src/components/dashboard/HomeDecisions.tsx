'use client';

import Link from 'next/link';
import { Button, LinkButton } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { PriorityPill, SectionCard } from '@/components/dashboard/HomeParts';
import type { GlyphName, Tint } from '@/components/dashboard/Glyph';
import { rupees } from '@/utils/format.utils';
import { ago } from '@/utils/date.utils';
import type { HomeData, HomeDecision, HomeDecisionGroup } from '@/types/dashboard.types';

const ROWS = 5;
const RANK = { urgent: 0, high: 1, normal: 2 } as const;

const LOOK: Record<HomeDecisionGroup, { icon: GlyphName; tint: Tint; tag: string; allHref: string; allLabel: string }> = {
  AWARD: { icon: 'gavel', tint: 'green', tag: 'Award', allHref: '/approvals', allLabel: 'View all' },
  CLAIM: { icon: 'alert', tint: 'red', tag: 'Claim', allHref: '/approvals', allLabel: 'View all' },
  EXCEPTION: { icon: 'alert', tint: 'orange', tag: 'Exception', allHref: '/approvals', allLabel: 'View all' },
  PAYMENT: { icon: 'receipt', tint: 'teal', tag: 'Invoice', allHref: '/approvals', allLabel: 'Review invoices' },
  RATE_CARD: { icon: 'document', tint: 'orange', tag: 'Rate card', allHref: '/masters?tab=rate-cards', allLabel: 'Open rate cards' },
  POD: { icon: 'document', tint: 'purple', tag: 'POD', allHref: '/shipments?view=pods_pending', allLabel: 'Review POD' },
  QUOTES_IN: { icon: 'gavel', tint: 'green', tag: 'Quotes', allHref: '/shipments?view=to_award', allLabel: 'Compare & award' },
  NO_QUOTES: { icon: 'alert', tint: 'orange', tag: 'No quotes', allHref: '/shipments', allLabel: 'Open shipment' },
  ALL_PASSED: { icon: 'alert', tint: 'red', tag: 'All passed', allHref: '/shipments', allLabel: 'Open shipment' },
};

/** Quote-stage rows have no approval; their button opens the shipment, where quotes are compared and awarded. */
const SHIPMENT_LINK: ReadonlySet<HomeDecisionGroup> = new Set(['POD', 'QUOTES_IN', 'NO_QUOTES', 'ALL_PASSED']);

const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });

/** "Overdue since 5 Dec", "Due 15 Dec" or "Waiting 2 days"; nothing when the item has neither. */
function timing(d: HomeDecision) {
  if (d.dueDate) return new Date(d.dueDate).getTime() < Date.now() ? `Overdue since ${shortDate(d.dueDate)}` : `Due ${shortDate(d.dueDate)}`;
  return d.waitingSince ? `Waiting ${ago(d.waitingSince)}` : undefined;
}

/**
 * Needs your action: one flat list, most urgent first (approvals, invoices, rate card expiry, PODs), top 5, with a
 * footer link to all when more are waiting. Same limit and claim rules as before. A row is [priority]
 * [title / ref · when · reason] [amount] [actions]; the title is never cut off.
 */
export function HomeDecisions({
  data,
  role,
  limit,
  busy,
  onApprove,
}: {
  data: NonNullable<HomeData['decisions']>;
  role: string | undefined;
  limit: number | null;
  busy: string | null;
  onApprove: (d: HomeDecision) => void;
}) {
  const sorted = data.items.map((d, i) => ({ d, i })).sort((a, b) => RANK[a.d.priority] - RANK[b.d.priority] || a.i - b.i).map((x) => x.d);
  // Top 5 on Home. When more are waiting, the badge reads "5 of 7" so it always matches the rows on screen, and the
  // footer links to the full list.
  const rows = sorted.slice(0, ROWS);

  return (
    <SectionCard
      id="decisions-title"
      title="Needs your action"
      subtitle="Waiting for you to act"
      link={
        data.count > 0 ? (
          <span className="rounded-full bg-tone-action-bg px-2 py-0.5 text-xs font-semibold text-tone-action">{data.count > rows.length ? `${rows.length} of ${data.count}` : data.count}</span>
        ) : undefined
      }
      footer={
        data.count > rows.length ? (
          <Link href="/approvals" className="inline-flex min-h-[32px] items-center gap-1 text-sm font-semibold text-brand-dark hover:underline touch:min-h-[44px]">
            View all {data.count} item{data.count === 1 ? '' : 's'}
            <Icon name="arrow-right" size={14} />
          </Link>
        ) : undefined
      }
    >
      {rows.length === 0 && (
        <p className="px-4 py-3 text-sm text-ink-muted">
          <span className="font-semibold text-ink">Nothing waiting for you.</span> New approvals arrive here.
        </p>
      )}
      {rows.length > 0 && (
        <ul className="divide-y divide-line-faint">
          {rows.map((d) => {
            const look = LOOK[d.group];
            const canApprove = d.group === 'CLAIM' ? role === 'LOGISTICS_HEAD' : limit != null && (d.amount ?? 0) <= limit;
            const sub = d.detail ?? (d.carrier && d.group === 'POD' ? d.carrier : undefined);
            const when = timing(d);
            const hot = d.priority === 'urgent' || (!!d.dueDate && new Date(d.dueDate).getTime() < Date.now());
            return (
              <li key={d.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 sm:flex-nowrap">
                <span className="w-14 shrink-0 self-start pt-0.5">
                  <PriorityPill priority={d.priority} />
                </span>
                <span className="min-w-0 flex-1">
                  {/* A shipment number never breaks across lines at its hyphen. */}
                  <span className="block font-semibold">
                    {d.title.split(/(SH-\d+)/).map((part, i) => (i % 2 ? <span key={i} className="whitespace-nowrap">{part}</span> : part))}
                  </span>
                  <span className="block text-xs text-ink-muted">
                    <span data-testid="approval-ref" className="font-medium text-ink-soft">
                      {d.ref}
                    </span>
                    {when && <span className={hot ? 'font-semibold text-tone-danger' : ''}> · {when}</span>}
                    {sub && <span> · {sub}</span>}
                  </span>
                </span>
                <span className="flex w-full items-center justify-end gap-3 sm:w-auto">
                  {d.amount != null && <span className="tabular mr-auto whitespace-nowrap pl-[68px] text-right font-semibold sm:mr-0 sm:pl-0">{rupees(d.amount)}</span>}
                  <span className="flex shrink-0 items-center justify-end gap-2 sm:w-[168px]">
                    {d.approvalId ? (
                      <>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => onApprove(d)}
                          loading={busy === d.approvalId}
                          disabled={!canApprove}
                          title={
                            canApprove
                              ? undefined
                              : d.group === 'CLAIM'
                                ? 'Only the Head – Logistics approves claims'
                                : limit == null
                                  ? "Your role can't approve"
                                  : `Above your limit of ${rupees(limit)}`
                          }
                        >
                          Approve
                        </Button>
                        <LinkButton href={`/shipments/${d.tripId}`} size="sm" variant="ghost">
                          Review
                        </LinkButton>
                      </>
                    ) : (
                      <LinkButton href={SHIPMENT_LINK.has(d.group) && d.tripId ? `/shipments/${d.tripId}` : look.allHref} size="sm" variant="secondary">
                        {look.allLabel}
                      </LinkButton>
                    )}
                  </span>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </SectionCard>
  );
}
