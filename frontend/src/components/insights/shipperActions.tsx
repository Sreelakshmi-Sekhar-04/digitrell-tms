'use client';

import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useApi } from '@/hooks/useApi';
import { Button } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/Card';
import { rupees } from '@/utils/format.utils';
import { ago } from '@/utils/date.utils';
import type { ApprovalItem } from '@/types/approval.types';
import type { Carrier } from '@/types/master.types';
import type { InsightItem, ShipperIntelligence } from '@/types/intelligence.types';
import {
  Confirm,
  ItemRow,
  List,
  Note,
  rowBtn,
  type ActionProps,
  type ActionRegistry,
  type ActionStep,
  type Ctx,
} from './insightActionKit';

const APPROVAL_KINDS: Record<string, string[]> = {
  APPROVALS_WAITING: ['PAYMENT', 'AWARD'],
  CLAIMS_OPEN: ['CLAIM'],
  EXCEPTIONS_OPEN: ['EXCEPTION'],
};

/** The shipments behind a trip insight (or, with `lane`, the late ones on that lane). */
function tripsFor(item: InsightItem, intel: ShipperIntelligence, lane?: string) {
  return intel.operational.attentionTrips.filter((t) =>
    lane
      ? t.lane === lane
      : item.code === 'PICKUP_LATE' || (item.code === 'DELAYED_SHIPMENTS' ? t.health === 'delayed' : t.health === 'at-risk'),
  );
}

function TripItems({
  item,
  intel,
  ctx,
  lane,
}: {
  item: InsightItem;
  intel: ShipperIntelligence;
  ctx: Ctx;
  /** Only the shipments on this lane (used by the lane insight). */
  lane?: string;
}) {
  const [asking, setAsking] = useState<string | null>(null);
  const trips = tripsFor(item, intel, lane);
  if (!trips.length) return <Note>The shipments behind this insight are listed on the Shipments page.</Note>;
  return (
    <List label="Affected shipments">
      {trips.map((t) => (
        <ItemRow
          key={t.tripId}
          done={ctx.done.has(t.tripId)}
          title={`${t.shipment} · ${t.lane}`}
          sub={`${t.carrier ?? 'No carrier yet'}${t.hoursLate != null ? ` · ${t.hoursLate} h late` : ''}${t.reasons.length ? ` · ${t.reasons.join(', ')}` : ''}`}
          actions={
            <>
              <Button
                size="sm"
                variant="secondary"
                className="min-h-[36px] touch:min-h-[44px]"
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
            done={ctx.done.has(a.id)}
            title={`${a.ref} · ${a.summary}`}
            sub={`${a.reason} · ${rupees(a.amount)} · waiting ${ago(a.createdAt)}`}
            actions={
              <>
                <Button
                  size="sm"
                  className="min-h-[36px] touch:min-h-[44px]"
                  disabled={!can}
                  title={why}
                  onClick={() => setAsking({ id: a.id, kind: 'approve' })}
                >
                  Approve
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  className="min-h-[36px] touch:min-h-[44px]"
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

function PodItems({ ctx }: { ctx: Ctx }) {
  const res = useApi<{
    trips: { id: string; number: string; origin: string | null; destination: string | null; carrier: string | null }[];
  }>('/trips?tab=delivered');
  const [asking, setAsking] = useState<string | null>(null);
  if (!res.data) return res.error ? <Note>{res.error}</Note> : <Skeleton lines={3} />;
  if (!res.data.trips.length) return <Note>No delivered shipment is waiting for a POD review.</Note>;
  return (
    <List label="Shipments waiting for POD review">
      {res.data.trips.slice(0, 8).map((t) => (
        <ItemRow
          key={t.id}
          done={ctx.done.has(t.id)}
          title={`${t.number} · ${t.origin ?? '?'} → ${t.destination ?? '?'}`}
          sub={t.carrier ?? undefined}
          actions={
            <>
              <Button size="sm" className="min-h-[36px] touch:min-h-[44px]" onClick={() => setAsking(t.id)}>
                Accept POD
              </Button>
              <Link href={`/shipments/${t.id}`} className={rowBtn}>
                Review POD
              </Link>
            </>
          }
          confirm={
            asking === t.id && (
              <Confirm
                text={`Accept the POD for ${t.number}? The carrier can then raise the invoice.`}
                confirmLabel="Accept POD"
                busy={ctx.busy === t.id}
                onCancel={() => setAsking(null)}
                onConfirm={() =>
                  ctx
                    .act(t.id, () => api(`/trips/${t.id}/pod/accept`, { method: 'POST' }), `POD for ${t.number} accepted.`)
                    .then(() => {
                      setAsking(null);
                      res.reload();
                    })
                }
              />
            )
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
        done={ctx.done.has('priority')}
        title={name}
        sub={sub}
        actions={
          <>
            <Link href="/reports" className={rowBtn}>
              View scorecard
            </Link>
            <label className="flex items-center gap-1.5 text-xs text-ink-muted">
              <span className="sr-only sm:not-sr-only">Priority</span>
              <select
                aria-label={`Change carrier priority for ${name}`}
                disabled={!master || !isHead}
                title={isHead ? undefined : 'Only the Head – Logistics changes carrier priority'}
                value={pick ?? master?.priority ?? 'NORMAL'}
                onChange={(e) => setPick(e.target.value)}
                className="h-11 rounded-btn border border-line-strong bg-surface px-2 text-sm font-semibold text-ink disabled:opacity-60"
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
          done={ctx.done.has(r.tripId)}
          title={`${r.shipment}${r.carrier ? ` · ${r.carrier}` : ''}`}
          sub={`Agreed ${rupees(r.agreed)}, invoiced ${rupees(r.invoiced)} (${r.difference! > 0 ? '+' : '−'}${rupees(Math.abs(r.difference!))})`}
          actions={
            <>
              <Button size="sm" variant="secondary" className="min-h-[36px] touch:min-h-[44px]" onClick={() => setAsking(r.tripId)}>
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

// ---------- Asks to carriers and carrier priority ----------

type RateKind = 'RENEWAL' | 'REVIEW' | 'CONTRACT';
const RATE_ASK: Record<RateKind, { button: string; text: (c: string) => string; ok: (c: string) => string }> = {
  RENEWAL: {
    button: 'Ask to renew',
    text: (c) => `Ask ${c} to renew their rate card? They get a notification.`,
    ok: (c) => `${c} asked to renew their rate card.`,
  },
  REVIEW: {
    button: 'Ask for rate review',
    text: (c) => `Ask ${c} to send their best rates? They get a notification. Nothing is awarded or changed.`,
    ok: (c) => `${c} asked for a rate review.`,
  },
  CONTRACT: {
    button: 'Ask for contract rates',
    text: (c) => `Ask ${c} for contract rates on your regular lanes? They get a notification.`,
    ok: (c) => `${c} asked for contract rates.`,
  },
};

/** Carriers to ask: those whose rate card ends soon (renewal) or your top carriers by freight spend. */
function RateRequestItems({ kind, intel, ctx }: { kind: RateKind; intel: ShipperIntelligence | null; ctx: Ctx }) {
  const { user } = useAuth();
  const res = useApi<{ carriers: Carrier[] }>('/carriers');
  const [asking, setAsking] = useState<string | null>(null);
  if (!res.data) return res.error ? <Note>{res.error}</Note> : <Skeleton lines={2} />;
  const isHead = user?.role === 'LOGISTICS_HEAD';
  const spenders = (intel?.financial.carriers ?? [])
    .filter((c) => (c.spend ?? 0) > 0)
    .sort((a, b) => (b.spend ?? 0) - (a.spend ?? 0))
    .map((c) => c.carrier);
  const rows =
    kind === 'RENEWAL'
      ? res.data.carriers.filter((c) => c.rateCard?.expiringSoon)
      : spenders.slice(0, 3).flatMap((n) => res.data!.carriers.filter((c) => c.name === n && c.isActive));
  if (!rows.length) return kind === 'RENEWAL' ? <Note>No rate card ends soon.</Note> : null;
  const copy = RATE_ASK[kind];
  return (
    <List label="Ask carriers for rates">
      {rows.map((c) => {
        const key = `${kind}:${c.id}`;
        return (
          <ItemRow
            key={key}
            done={ctx.done.has(key)}
            title={kind === 'RENEWAL' ? `${c.name}'s rate card` : c.name}
            sub={
              kind === 'RENEWAL'
                ? `Ends in ${c.rateCard?.daysToExpiry ?? '?'} day${c.rateCard?.daysToExpiry === 1 ? '' : 's'}`
                : 'One of your top carriers by freight spend'
            }
            actions={
              <>
                <Button
                  size="sm"
                  className="min-h-[36px] touch:min-h-[44px]"
                  disabled={!isHead}
                  title={isHead ? undefined : 'Only the Head – Logistics asks carriers for rates'}
                  onClick={() => setAsking(key)}
                >
                  {copy.button}
                </Button>
                <Link href="/masters?tab=rate-cards" className={rowBtn}>
                  Open rate cards
                </Link>
              </>
            }
            confirm={
              asking === key && (
                <Confirm
                  text={copy.text(c.name)}
                  confirmLabel={copy.button}
                  busy={ctx.busy === key}
                  onCancel={() => setAsking(null)}
                  onConfirm={() =>
                    ctx
                      .act(key, () => api(`/insights/carriers/${c.id}/rate-request`, { method: 'POST', json: { kind } }), copy.ok(c.name))
                      .then(() => setAsking(null))
                  }
                />
              )
            }
          />
        );
      })}
    </List>
  );
}

/** Carriers with the lowest on-time rate: move one to Backup so it is asked last for new loads. */
function WeakCarrierItems({ intel, ctx }: { intel: ShipperIntelligence; ctx: Ctx }) {
  const { user } = useAuth();
  const res = useApi<{ carriers: Carrier[] }>('/carriers');
  const [asking, setAsking] = useState<string | null>(null);
  if (!res.data) return res.error ? <Note>{res.error}</Note> : <Skeleton lines={2} />;
  const isHead = user?.role === 'LOGISTICS_HEAD';
  const rows = intel.operational.carrierChanges
    .filter((c) => c.onTimePct != null && c.onTimePct < 90)
    .sort((a, b) => a.onTimePct! - b.onTimePct!)
    .slice(0, 2)
    .flatMap((c) => res.data!.carriers.filter((m) => m.name === c.carrier).map((m) => ({ m, c })));
  if (!rows.length) return null;
  return (
    <List label="Carriers with the lowest on-time rate">
      {rows.map(({ m, c }) => {
        const key = `backup:${m.id}`;
        return (
          <ItemRow
            key={key}
            done={ctx.done.has(key) || m.priority === 'BACKUP'}
            title={m.name}
            sub={`On-time ${c.onTimePct}% over ${c.delivered} deliveries (all lanes)${m.priority === 'BACKUP' ? ' · already Backup' : ''}`}
            actions={
              <Button
                size="sm"
                variant="secondary"
                className="min-h-[36px] touch:min-h-[44px]"
                disabled={!isHead || m.priority === 'BACKUP'}
                title={isHead ? undefined : 'Only the Head – Logistics changes carrier priority'}
                onClick={() => setAsking(key)}
              >
                Move to Backup
              </Button>
            }
            confirm={
              asking === key && (
                <Confirm
                  text={`Make ${m.name} a Backup carrier? Future quote requests ask them last.`}
                  confirmLabel="Move to Backup"
                  busy={ctx.busy === key}
                  onCancel={() => setAsking(null)}
                  onConfirm={() =>
                    ctx
                      .act(key, () => api(`/carriers/${m.id}`, { method: 'PATCH', json: { priority: 'BACKUP' } }), `${m.name} is now a backup carrier.`)
                      .then(() => {
                        setAsking(null);
                        res.reload();
                      })
                  }
                />
              )
            }
          />
        );
      })}
    </List>
  );
}

// ---------- Registry: insight code -> action steps ----------

const sh = (p: ActionProps) => p.intel as ShipperIntelligence | null;
const trips: ActionStep = (p) => {
  const i = sh(p);
  return i ? <TripItems item={p.item} intel={i} ctx={p.ctx} /> : null;
};
const approvals: ActionStep = (p) => <ApprovalItems item={p.item} ctx={p.ctx} />;
const rateCardLinks: ActionStep = (p) => <RateCardItems item={p.item} />;
const pods: ActionStep = (p) => <PodItems ctx={p.ctx} />;
const carrierPriority: ActionStep = (p) => {
  const i = sh(p);
  return i ? <CarrierItems item={p.item} intel={i} ctx={p.ctx} /> : null;
};
const laneInfo: ActionStep = (p) => {
  const i = sh(p);
  return i ? <LaneItems item={p.item} intel={i} /> : null;
};
const laneTrips: ActionStep = (p) => {
  const i = sh(p);
  return i ? <TripItems item={p.item} intel={i} ctx={p.ctx} lane={p.item.entityKey} /> : null;
};
const weakCarriers: ActionStep = (p) => {
  const i = sh(p);
  return i ? <WeakCarrierItems intel={i} ctx={p.ctx} /> : null;
};
const budgetLanes: ActionStep = (p) => {
  const i = sh(p);
  return i ? <BudgetItems intel={i} /> : null;
};
const invoices: ActionStep = (p) => {
  const i = sh(p);
  return i ? <InvoiceItems intel={i} ctx={p.ctx} /> : null;
};
const rateAsk = (kind: RateKind): ActionStep =>
  function RateAsk(p) {
    return <RateRequestItems kind={kind} intel={sh(p)} ctx={p.ctx} />;
  };

/** Shipper insight code -> the steps shown under "Recommended fix". Add a code here to give it an action. */
export const shipperActions: ActionRegistry = {
  DELAYED_SHIPMENTS: [trips],
  AT_RISK_SHIPMENTS: [trips],
  PICKUP_LATE: [trips],
  APPROVALS_WAITING: [approvals],
  CLAIMS_OPEN: [approvals],
  EXCEPTIONS_OPEN: [approvals],
  PODS_PENDING: [pods],
  RATE_CARDS_EXPIRING: [rateAsk('RENEWAL')],
  HIGH_SPOT_SHARE: [rateAsk('CONTRACT'), rateCardLinks],
  CARRIER_ON_TIME_DROP: [carrierPriority],
  CARRIER_LOW_ACCEPTANCE: [carrierPriority],
  LANE_ON_TIME_LOW: [laneTrips, weakCarriers, laneInfo],
  OVER_BUDGET: [rateAsk('REVIEW'), budgetLanes],
  RATE_DISCREPANCY: [invoices],
};
