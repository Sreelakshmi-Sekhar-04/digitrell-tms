'use client';

import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { api, ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/hooks/useApi';
import { Button } from '@/components/ui/Button';
import { Drawer } from '@/components/ui/Drawer';
import { Chip } from '@/components/ui/Chip';
import { useToast } from '@/components/ui/Toast';
import { Skeleton } from '@/components/ui/Card';
import { FiguresTable, TargetLink } from '@/components/dashboard/AiInsightParts';
import { rupees } from '@/utils/format.utils';
import { ago } from '@/utils/date.utils';
import type { ApprovalItem } from '@/types/approval.types';
import type { Carrier } from '@/types/master.types';
import type { CarrierIntelligence, InsightItem, ShipperIntelligence } from '@/types/intelligence.types';
import { CATEGORY_LABEL, StatusChip, severityOf } from './InsightFeedParts';
import { impactOf } from './insightImpact';

const rowBtn =
  'inline-flex min-h-[44px] items-center justify-center whitespace-nowrap rounded-btn border border-line-strong bg-white px-3 text-[13px] font-semibold hover:bg-brand-soft';

/** Which kind of affected items each shipper detector code shows, and with what actions. */
type Group = 'trips' | 'approvals' | 'rate-cards' | 'pods' | 'carrier' | 'lane' | 'budget' | 'invoices' | 'none';
const GROUP: Record<string, Group> = {
  DELAYED_SHIPMENTS: 'trips',
  AT_RISK_SHIPMENTS: 'trips',
  PICKUP_LATE: 'trips',
  APPROVALS_WAITING: 'approvals',
  CLAIMS_OPEN: 'approvals',
  EXCEPTIONS_OPEN: 'approvals',
  RATE_CARDS_EXPIRING: 'rate-cards',
  HIGH_SPOT_SHARE: 'rate-cards',
  PODS_PENDING: 'pods',
  CARRIER_ON_TIME_DROP: 'carrier',
  CARRIER_LOW_ACCEPTANCE: 'carrier',
  LANE_ON_TIME_LOW: 'lane',
  OVER_BUDGET: 'budget',
  RATE_DISCREPANCY: 'invoices',
};
const APPROVAL_KINDS: Record<string, string[]> = {
  APPROVALS_WAITING: ['PAYMENT', 'AWARD'],
  CLAIMS_OPEN: ['CLAIM'],
  EXCEPTIONS_OPEN: ['EXCEPTION'],
};

interface Ctx {
  /** Runs a change: shows a toast, reloads the page data and tells the shell approvals changed. */
  act: (key: string, fn: () => Promise<unknown>, ok: string) => Promise<void>;
  busy: string | null;
}

/** An inline confirm step: the change only happens when the person presses the confirm button. */
function Confirm({
  text,
  confirmLabel,
  onConfirm,
  onCancel,
  busy,
  reason,
}: {
  text: string;
  confirmLabel: string;
  onConfirm: (reason: string) => void;
  onCancel: () => void;
  busy: boolean;
  /** When set, a reason is required (and sent). */
  reason?: { label: string };
}) {
  const [r, setR] = useState('');
  const missing = !!reason && !r.trim();
  return (
    <div
      role="group"
      aria-label="Confirm"
      className="mt-2 flex flex-col gap-2 rounded-lg bg-tone-action-bg px-3 py-2.5 text-[13px]"
    >
      <p className="font-semibold text-[#6B2E08]">{text}</p>
      {reason && (
        <label className="flex flex-col gap-1">
          <span className="text-[12.5px] font-medium">{reason.label}</span>
          <input
            value={r}
            maxLength={200}
            onChange={(e) => setR(e.target.value)}
            className="h-11 rounded-btn border border-line-strong bg-white px-3 text-sm"
          />
        </label>
      )}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" loading={busy} disabled={missing} onClick={() => onConfirm(r.trim())}>
          {confirmLabel}
        </Button>
        <Button size="sm" variant="secondary" onClick={onCancel} disabled={busy}>
          Not now
        </Button>
      </div>
    </div>
  );
}

/** One affected item: what it is, then its actions, then an optional confirm step. */
function ItemRow({
  title,
  sub,
  actions,
  confirm,
}: {
  title: ReactNode;
  sub?: ReactNode;
  actions: ReactNode;
  confirm?: ReactNode;
}) {
  return (
    <li className="rounded-lg border border-line bg-white px-3 py-2.5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="mr-auto min-w-0">
          <p className="truncate text-[13.5px] font-semibold">{title}</p>
          {sub && <p className="text-[12.5px] text-ink-muted">{sub}</p>}
        </div>
        <div className="flex flex-wrap gap-2">{actions}</div>
      </div>
      {confirm}
    </li>
  );
}

const List = ({ label, children }: { label: string; children: ReactNode }) => (
  <ul aria-label={label} className="m-0 flex list-none flex-col gap-2 p-0">
    {children}
  </ul>
);
const Note = ({ children }: { children: ReactNode }) => <p className="text-[13px] text-ink-muted">{children}</p>;

// ---------- Shipper item lists ----------

function TripItems({ item, intel, ctx }: { item: InsightItem; intel: ShipperIntelligence; ctx: Ctx }) {
  const [asking, setAsking] = useState<string | null>(null);
  const trips = intel.operational.attentionTrips.filter(
    (t) =>
      item.code === 'PICKUP_LATE' ||
      (item.code === 'DELAYED_SHIPMENTS' ? t.health === 'delayed' : t.health === 'at-risk'),
  );
  if (!trips.length) return <Note>The shipments behind this insight are listed on the Shipments page.</Note>;
  return (
    <List label="Affected shipments">
      {trips.map((t) => (
        <ItemRow
          key={t.tripId}
          title={`${t.shipment} · ${t.lane}`}
          sub={`${t.carrier ?? 'No carrier yet'}${t.hoursLate != null ? ` · ${t.hoursLate} h late` : ''}${t.reasons.length ? ` · ${t.reasons.join(', ')}` : ''}`}
          actions={
            <>
              <Button
                size="sm"
                variant="secondary"
                className="min-h-[44px]"
                disabled={!t.carrier}
                onClick={() => setAsking(t.tripId)}
              >
                Remind carrier
              </Button>
              <Link href={`/shipments/${t.tripId}`} className={rowBtn}>
                Open shipment
              </Link>
            </>
          }
          confirm={
            asking === t.tripId && (
              <Confirm
                text={`Send ${t.carrier} a reminder to update ${t.shipment}?`}
                confirmLabel="Send reminder"
                busy={ctx.busy === t.tripId}
                onCancel={() => setAsking(null)}
                onConfirm={() =>
                  ctx
                    .act(
                      t.tripId,
                      () => api(`/insights/trips/${t.tripId}/remind-carrier`, { method: 'POST' }),
                      `Reminder sent to ${t.carrier}.`,
                    )
                    .then(() => setAsking(null))
                }
              />
            )
          }
        />
      ))}
    </List>
  );
}

function ApprovalItems({ item, ctx }: { item: InsightItem; ctx: Ctx }) {
  const { user } = useAuth();
  const res = useApi<{ approvals: ApprovalItem[] }>('/approvals');
  const [asking, setAsking] = useState<{ id: string; kind: 'approve' | 'reject' } | null>(null);
  if (!res.data) return res.error ? <Note>{res.error}</Note> : <Skeleton lines={3} />;
  const kinds = APPROVAL_KINDS[item.code] ?? [];
  const rows = res.data.approvals.filter((a) => kinds.includes(a.kind));
  if (!rows.length) return <Note>Nothing is waiting for a decision right now.</Note>;
  const limit = user?.approvalLimit ?? null;
  const done = async (id: string, fn: () => Promise<unknown>, ok: string) => {
    await ctx.act(id, fn, ok);
    setAsking(null);
    res.reload();
  };
  return (
    <List label="Waiting for a decision">
      {rows.map((a) => {
        // Same rule as the Home decisions card: claims by the Head - Logistics, the rest within the approval limit.
        const can = a.kind === 'CLAIM' ? user?.role === 'LOGISTICS_HEAD' : limit != null && a.amount <= limit;
        const why = can
          ? undefined
          : a.kind === 'CLAIM'
            ? 'Only the Head – Logistics approves claims'
            : limit == null
              ? "Your role can't approve"
              : `Above your limit of ${rupees(limit)}`;
        return (
          <ItemRow
            key={a.id}
            title={`${a.ref} · ${a.summary}`}
            sub={`${a.reason} · ${rupees(a.amount)} · waiting ${ago(a.createdAt)}`}
            actions={
              <>
                <Button
                  size="sm"
                  className="min-h-[44px]"
                  disabled={!can}
                  title={why}
                  onClick={() => setAsking({ id: a.id, kind: 'approve' })}
                >
                  Approve
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  className="min-h-[44px]"
                  disabled={!can}
                  title={why}
                  onClick={() => setAsking({ id: a.id, kind: 'reject' })}
                >
                  Reject
                </Button>
                <Link href={`/shipments/${a.tripId}`} className={rowBtn}>
                  Review
                </Link>
              </>
            }
            confirm={
              asking?.id === a.id &&
              (asking.kind === 'approve' ? (
                <Confirm
                  text={`Approve ${a.ref} for ${rupees(a.amount)}?`}
                  confirmLabel="Approve"
                  busy={ctx.busy === a.id}
                  onCancel={() => setAsking(null)}
                  onConfirm={() =>
                    done(a.id, () => api(`/approvals/${a.id}/approve`, { method: 'POST' }), `${a.ref} approved.`)
                  }
                />
              ) : (
                <Confirm
                  text={`Reject ${a.ref}?`}
                  confirmLabel="Reject"
                  reason={{ label: 'Why are you rejecting? (required)' }}
                  busy={ctx.busy === a.id}
                  onCancel={() => setAsking(null)}
                  onConfirm={(reason) =>
                    done(
                      a.id,
                      () => api(`/approvals/${a.id}/reject`, { method: 'POST', json: { reason } }),
                      `${a.ref} rejected.`,
                    )
                  }
                />
              ))
            }
          />
        );
      })}
    </List>
  );
}

function RateCardItems({ item }: { item: InsightItem }) {
  const res = useApi<{ carriers: Carrier[] }>('/carriers');
  if (!res.data) return res.error ? <Note>{res.error}</Note> : <Skeleton lines={2} />;
  const rows = item.code === 'HIGH_SPOT_SHARE' ? [] : res.data.carriers.filter((c) => c.rateCard?.expiringSoon);
  return (
    <List label="Rate cards and next steps">
      {rows.map((c) => (
        <ItemRow
          key={c.id}
          title={`${c.name}'s rate card`}
          sub={`Ends in ${c.rateCard?.daysToExpiry ?? '?'} day${c.rateCard?.daysToExpiry === 1 ? '' : 's'}`}
          actions={
            <Link href="/masters?tab=rate-cards" className={rowBtn}>
              Open rate card
            </Link>
          }
        />
      ))}
      {item.code === 'HIGH_SPOT_SHARE' && (
        <ItemRow
          title="Move spot loads onto contract rates"
          sub="Extend or add rate cards for the lanes you book most."
          actions={
            <>
              <Link href="/masters?tab=rate-cards" className={rowBtn}>
                Open rate cards
              </Link>
              <Link href="/shipments/new" className={rowBtn}>
                Request quotes
              </Link>
            </>
          }
        />
      )}
      {rows.length === 0 && item.code !== 'HIGH_SPOT_SHARE' && <Note>No rate card ends soon.</Note>}
    </List>
  );
}

function PodItems() {
  const res = useApi<{
    trips: { id: string; number: string; origin: string | null; destination: string | null; carrier: string | null }[];
  }>('/trips?tab=delivered');
  if (!res.data) return res.error ? <Note>{res.error}</Note> : <Skeleton lines={3} />;
  if (!res.data.trips.length) return <Note>No delivered shipment is waiting for a POD review.</Note>;
  return (
    <List label="Shipments waiting for POD review">
      {res.data.trips.slice(0, 8).map((t) => (
        <ItemRow
          key={t.id}
          title={`${t.number} · ${t.origin ?? '?'} → ${t.destination ?? '?'}`}
          sub={t.carrier ?? undefined}
          actions={
            <Link href={`/shipments/${t.id}`} className={rowBtn}>
              Review POD
            </Link>
          }
        />
      ))}
    </List>
  );
}

const PRIORITIES = [
  { id: 'PREFERRED', label: 'Preferred' },
  { id: 'NORMAL', label: 'Normal' },
  { id: 'BACKUP', label: 'Backup' },
];

function CarrierItems({ item, intel, ctx }: { item: InsightItem; intel: ShipperIntelligence; ctx: Ctx }) {
  const { user } = useAuth();
  const res = useApi<{ carriers: Carrier[] }>('/carriers');
  const [pick, setPick] = useState<string | null>(null);
  const name = item.entityKey;
  const master = res.data?.carriers.find((c) => c.name === name);
  const change = intel.operational.carrierChanges.find((c) => c.carrier === name);
  const acc = intel.operational.carrierAcceptance.find((c) => c.carrier === name);
  const isHead = user?.role === 'LOGISTICS_HEAD';
  const sub =
    item.code === 'CARRIER_ON_TIME_DROP' && change
      ? `On-time ${change.onTimePct ?? '—'}% (was ${change.previousOnTimePct ?? '—'}%) over ${change.delivered} deliveries`
      : acc
        ? `Accepted ${acc.acceptancePct ?? '—'}% of ${acc.offers} requests`
        : undefined;
  return (
    <List label="Affected carrier">
      <ItemRow
        title={name}
        sub={sub}
        actions={
          <>
            <Link href="/reports" className={rowBtn}>
              View scorecard
            </Link>
            <label className="flex items-center gap-1.5 text-[12.5px] text-ink-muted">
              <span className="sr-only sm:not-sr-only">Priority</span>
              <select
                aria-label={`Change carrier priority for ${name}`}
                disabled={!master || !isHead}
                title={isHead ? undefined : 'Only the Head – Logistics changes carrier priority'}
                value={pick ?? master?.priority ?? 'NORMAL'}
                onChange={(e) => setPick(e.target.value)}
                className="h-11 rounded-btn border border-line-strong bg-white px-2 text-[13px] font-semibold text-ink disabled:opacity-60"
              >
                {PRIORITIES.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>
          </>
        }
        confirm={
          pick &&
          master &&
          pick !== master.priority && (
            <Confirm
              text={`Change ${name} to ${PRIORITIES.find((p) => p.id === pick)?.label} priority? Future quote requests follow this order.`}
              confirmLabel="Change priority"
              busy={ctx.busy === 'priority'}
              onCancel={() => setPick(null)}
              onConfirm={() =>
                ctx
                  .act(
                    'priority',
                    () => api(`/carriers/${master.id}`, { method: 'PATCH', json: { priority: pick } }),
                    `${name} is now ${pick.toLowerCase()} priority.`,
                  )
                  .then(() => {
                    setPick(null);
                    res.reload();
                  })
              }
            />
          )
        }
      />
    </List>
  );
}

function LaneItems({ item, intel }: { item: InsightItem; intel: ShipperIntelligence }) {
  const l = intel.operational.lanes.find((x) => x.lane === item.entityKey);
  return (
    <List label="Affected lane">
      <ItemRow
        title={item.entityKey}
        sub={l ? `On-time ${l.onTimePct ?? '—'}% over ${l.delivered} deliveries` : undefined}
        actions={
          <Link href="/shipments" className={rowBtn}>
            Open shipments
          </Link>
        }
      />
    </List>
  );
}

function BudgetItems({ intel }: { intel: ShipperIntelligence }) {
  const rows = intel.financial.lanes.filter((l) => l.budget != null && l.spend != null && l.spend > l.budget);
  return (
    <List label="Lanes over budget">
      {rows.map((l) => (
        <ItemRow
          key={l.lane}
          title={l.lane}
          sub={`Spent ${rupees(l.spend)} against ${rupees(l.budget)} (over by ${rupees(l.spend! - l.budget!)})`}
          actions={
            <>
              <Link href="/reports" className={rowBtn}>
                Open report
              </Link>
              <Link href="/shipments/new" className={rowBtn}>
                Request quotes
              </Link>
            </>
          }
        />
      ))}
      {!rows.length && <Note>No lane is over budget in this period.</Note>}
    </List>
  );
}

function InvoiceItems({ intel, ctx }: { intel: ShipperIntelligence; ctx: Ctx }) {
  const [asking, setAsking] = useState<string | null>(null);
  const rows = intel.financial.discrepancies.rows;
  if (!rows.length) return <Note>No invoice differs from its agreed amount.</Note>;
  return (
    <List label="Invoices that differ from the agreed amount">
      {rows.map((r) => (
        <ItemRow
          key={r.tripId}
          title={`${r.shipment}${r.carrier ? ` · ${r.carrier}` : ''}`}
          sub={`Agreed ${rupees(r.agreed)}, invoiced ${rupees(r.invoiced)} (${r.difference! > 0 ? '+' : '−'}${rupees(Math.abs(r.difference!))})`}
          actions={
            <>
              <Button size="sm" variant="secondary" className="min-h-[44px]" onClick={() => setAsking(r.tripId)}>
                Query invoice
              </Button>
              <Link href={`/shipments/${r.tripId}`} className={rowBtn}>
                Open invoice
              </Link>
            </>
          }
          confirm={
            asking === r.tripId && (
              <Confirm
                text={`Send ${r.shipment}'s invoice back to the carrier?`}
                confirmLabel="Query invoice"
                reason={{ label: 'What should the carrier fix? (required)' }}
                busy={ctx.busy === r.tripId}
                onCancel={() => setAsking(null)}
                onConfirm={(reason) =>
                  ctx
                    .act(
                      r.tripId,
                      () => api(`/trips/${r.tripId}/invoice/query`, { method: 'POST', json: { reason } }),
                      `Invoice for ${r.shipment} sent back.`,
                    )
                    .then(() => setAsking(null))
                }
              />
            )
          }
        />
      ))}
    </List>
  );
}

// ---------- Carrier side: links out only ----------

function CarrierItemsList({ item, intel }: { item: InsightItem; intel: CarrierIntelligence }) {
  const trips = intel.operational.attentionTrips.filter((t) =>
    item.code === 'DELAYED_TRIPS'
      ? t.health === 'delayed'
      : item.code === 'AT_RISK_TRIPS'
        ? t.health === 'at-risk'
        : false,
  );
  if (!trips.length) return null;
  return (
    <List label="Affected trips">
      {trips.map((t) => (
        <ItemRow
          key={t.tripId}
          title={`${t.shipment} · ${t.lane}`}
          sub={`${t.hoursLate != null ? `${t.hoursLate} h late · ` : ''}${t.reasons.join(', ')}`}
          actions={
            <Link href={`/carrier/shipments/${t.tripId}`} className={rowBtn}>
              Open
            </Link>
          }
        />
      ))}
    </List>
  );
}

// ---------- The drawer ----------

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="flex flex-col gap-1.5">
    <h3 className="text-[12px] font-semibold uppercase tracking-wide text-ink-muted">{title}</h3>
    {children}
  </section>
);

export function InsightDrawer({
  item,
  side,
  intel,
  targetHref,
  onClose,
  onChanged,
  onAcknowledge,
  ackBusy,
}: {
  item: InsightItem | null;
  side: 'shipper' | 'carrier';
  intel: ShipperIntelligence | CarrierIntelligence | null;
  targetHref: Record<string, string>;
  onClose: () => void;
  /** Reload the feed and KPIs after a change. */
  onChanged: () => void;
  onAcknowledge: (id: string) => Promise<void>;
  ackBusy: boolean;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);

  const ctx: Ctx = {
    busy,
    act: async (key, fn, ok) => {
      setBusy(key);
      try {
        await fn();
        toast({ tone: 'success', title: ok });
        onChanged();
        window.dispatchEvent(new Event('dtms:approvals-changed'));
      } catch (err) {
        toast({
          tone: 'error',
          title: err instanceof ApiError ? err.body.message : 'That did not work. Please try again.',
        });
        throw err;
      } finally {
        setBusy(null);
      }
    },
  };
  // A failed action keeps its confirm step open; the toast already told the person why.
  const safe: Ctx = { ...ctx, act: (k, f, o) => ctx.act(k, f, o).catch(() => undefined) };

  if (!item)
    return (
      <Drawer open={false} title="" onClose={onClose}>
        {null}
      </Drawer>
    );
  const sev = severityOf(item);
  const group = GROUP[item.code] ?? 'none';
  const canAck = item.status !== 'ACKNOWLEDGED' && item.status !== 'RESOLVED';

  let items: ReactNode = null;
  if (intel && side === 'shipper') {
    const s = intel as ShipperIntelligence;
    items =
      group === 'trips' ? (
        <TripItems item={item} intel={s} ctx={safe} />
      ) : group === 'approvals' ? (
        <ApprovalItems item={item} ctx={safe} />
      ) : group === 'rate-cards' ? (
        <RateCardItems item={item} />
      ) : group === 'pods' ? (
        <PodItems />
      ) : group === 'carrier' ? (
        <CarrierItems item={item} intel={s} ctx={safe} />
      ) : group === 'lane' ? (
        <LaneItems item={item} intel={s} />
      ) : group === 'budget' ? (
        <BudgetItems intel={s} />
      ) : group === 'invoices' ? (
        <InvoiceItems intel={s} ctx={safe} />
      ) : null;
  } else if (intel && side === 'carrier') {
    items = <CarrierItemsList item={item} intel={intel as CarrierIntelligence} />;
  }

  return (
    <Drawer
      open
      wide
      title={item.title}
      subtitle={CATEGORY_LABEL[item.category] ?? item.category}
      onClose={onClose}
      footer={
        <>
          {canAck && (
            <Button variant="secondary" loading={ackBusy} onClick={() => onAcknowledge(item.id)}>
              Acknowledge
            </Button>
          )}
          <TargetLink
            target={item.target}
            label="Open"
            targetHref={targetHref}
            arrow
            className="!min-h-[44px] !rounded-btn !px-4 !text-[13px]"
          />
        </>
      }
    >
      <div className="flex flex-wrap items-center gap-2">
        <Chip tone={sev.tone}>{sev.label}</Chip>
        {item.status !== 'NEW' && <StatusChip status={item.status} />}
        <span className="text-[12.5px] text-ink-muted">
          <span className="font-semibold text-ink-soft">Impact:</span> {impactOf(item)}
        </span>
      </div>
      <Section title="What happened">
        <p className="text-sm leading-relaxed">{item.whatHappened}</p>
      </Section>
      <Section title="Why it matters">
        <p className="text-sm leading-relaxed text-ink-soft">{item.whyItMatters}</p>
      </Section>
      <Section title="Next step">
        <p className="text-sm leading-relaxed text-ink-soft">{item.recommendation}</p>
      </Section>
      {item.facts.length > 0 && (
        <Section title="Facts">
          <FiguresTable facts={item.facts} />
          <p className="text-[12px] text-ink-muted">
            {item.period ?? ''}
            {item.sampleSize ? ` · based on ${item.sampleSize}` : ''}
          </p>
        </Section>
      )}
      {items && <Section title="Affected items and actions">{items}</Section>}
    </Drawer>
  );
}
