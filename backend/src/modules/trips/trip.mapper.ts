import { deliveryReason } from './trip-attention';
import { toNumber } from '../../utils/number.utils';
import { isoDate } from '../../utils/format.utils';
import { IST_TIME_ZONE } from '../../constants/time.constants';
import { type TripFull } from '../tender/tender.service';
import { acceptedClaims, currentInvoice, invoiceChecks, podState } from '../billing/billing.service';
import type { AuditLog } from '@prisma/client';
import { ACTION_TEXT, AGENTS, GROUPS, OFFER_LABEL, REASON_SHOWN_FOR } from './trip.constants';
import { toMaterialDtos } from './material.mapper';
import { NO_HISTORY_TEXT, type CarrierHistory } from './carrier-history.service';
import { pickSuggested } from './carrier-suggest';
import { counterOf } from '../tender/carrier-quote.service';
import { partyOf } from '../masters/address.mapper';
import { consignmentOf } from '../documents/lr.mapper';
import { deliveryCodeForShipper } from './delivery-code.service';
import { bookedPackages } from './delivery.service';

const fmtTime = (d: Date) =>
  d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: IST_TIME_ZONE });

/** A request that closed with no quotes needs the shipper too. */
export const noQuotes = (t: TripFull) => t.status === 'QUOTES_REQUESTED' && !!t.quotesClosedAt;

export function groupOf(t: TripFull): keyof typeof GROUPS | 'waiting' {
  if (noQuotes(t) || t.status === 'QUOTES_RECEIVED') return 'action';
  for (const [g, statuses] of Object.entries(GROUPS))
    if ((statuses as readonly string[]).includes(t.status)) return g as keyof typeof GROUPS;
  return 'waiting';
}

const fmtDateTime = (d: Date) =>
  d.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: IST_TIME_ZONE,
  });
const fmtDate = (d: Date) => d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: IST_TIME_ZONE });

/** The problem the trip is on hold for, if any. */
export const openException = (t: TripFull) =>
  t.exceptions.find((x) => !['RESOLVED', 'NOTICE'].includes(x.status)) ?? null;

/** The one-line "Next step" column. */
export function nextStep(t: TripFull, podRule = 'DIGITAL'): string {
  const offered = t.quotes.find((q) => q.status === 'REQUESTED');
  const open = t.quotes.filter((q) => q.status === 'REQUESTED');
  const quoted = t.quotes.filter((q) => q.status === 'QUOTED').length;

  const inv = currentInvoice(t);
  switch (t.status) {
    case 'READY_FOR_PICKUP':
      return `Truck ${t.truckNumber ?? ''} reporting for pickup`.replace('  ', ' ');
    case 'IN_TRANSIT':
      return t.eta ? `ETA ${fmtDateTime(t.eta)}` : 'On the road';
    case 'DELIVERED':
      return t.documents.some((d) => d.kind === 'POD') ? 'Review the POD' : 'Waiting for the POD photo';
    case 'POD_RECEIVED':
      return podRule === 'HARD_COPY' && !t.podHardCopyAt
        ? 'Waiting for the POD hard copy'
        : 'Waiting for the carrier invoice';
    case 'INVOICED':
      if (!inv) return '—';
      if (inv.status === 'RECEIVED') return `Approve invoice ₹${Number(inv.total).toLocaleString('en-IN')}`;
      if (inv.status === 'APPROVED')
        return podRule !== 'DIGITAL' && !t.podHardCopyAt
          ? 'Pay after the POD hard copy arrives'
          : `Pay by ${fmtDate(inv.dueDate)}`;
      return 'Invoice queried; waiting for the carrier';
    case 'ON_HOLD': {
      const ex = openException(t);
      if (ex?.kind === 'REFUSED') return 'Delivery refused: decide what happens next';
      if (ex?.status === 'AWAITING_SHIPPER') return 'Approve or reject the proposed fix';
      const p = ex?.proposal as { label?: string } | null;
      return p?.label ? `Carrier fixing: ${p.label}` : 'Problem reported; carrier proposing a fix';
    }
    case 'CLOSED':
      return t.closedAt ? `Paid ${fmtDate(t.closedAt)}` : 'Closed';
    case 'QUOTES_RECEIVED':
      if (t.approvals.length) return 'Award pending approval';
      return `${quoted} ${quoted === 1 ? 'quote' : 'quotes'} received: compare and award`;
    case 'QUOTES_REQUESTED':
      if (t.sourcingMode === 'CONTRACT') {
        if (t.quotesClosedAt) return 'No carrier accepted: broadcast now or cancel';
        return open.length === 1
          ? `Offered to ${open[0]!.carrier.name} at the contract rate`
          : `Offered to ${open.length} carriers at contract rates; first to accept wins`;
      }
      if (t.sourcingMode === 'BROADCAST') {
        if (t.approvals.length) return 'Award pending approval';
        if (t.quotesClosedAt) return 'No quotes received: broadcast again or cancel';
        return `${quoted} of ${t.quotes.length} carriers quoted; window closes ${t.quoteDeadline ? fmtTime(t.quoteDeadline) : 'soon'}`;
      }
      if (t.quotesClosedAt) return 'No carrier accepted: send again or cancel';
      return offered
        ? `Offered to ${offered.carrier.name} at ₹${Number(offered.amount).toLocaleString('en-IN')}; answer by ${offered.respondBy ? fmtTime(offered.respondBy) : 'soon'}`
        : 'Offering the shipment';
    case 'AWARDED':
      return 'Carrier assigning truck';
    case 'TRUCK_CONFIRMED':
      return 'Carrier to issue the LR';
    case 'CANCELLED':
      return 'Cancelled';
    default:
      return '—';
  }
}

export function tripSummary(t: TripFull, podRule = 'DIGITAL') {
  return {
    id: t.id,
    number: t.number,
    status: t.status,
    sourcingMode: t.sourcingMode,
    group: groupOf(t),
    origin: t.pickupAddress?.city ?? t.lane?.origin ?? null,
    destination: t.dropAddress?.city ?? t.lane?.destination ?? null,
    material: t.material,
    materials: toMaterialDtos(t.materials),
    oversized: t.oversized,
    weightTonnes: t.weightKg != null ? toNumber(t.weightKg)! / 1000 : null,
    truckType: t.truckType,
    bodyType: t.bodyType,
    pickupDate: isoDate(t.pickupDate),
    reportingAt: t.reportingAt,
    // The shipper's delivery time; `eta` is the latest arrival the carrier or driver reported.
    expectedDeliveryAt: t.promisedEta,
    // Why it is delayed or at risk on time (the Home cards' rule), so screens can show the real cause.
    riskReason: deliveryReason(t),
    deliveryOrderNo: t.deliveryOrderNo,
    carrier: t.carrier?.name ?? null,
    amount: toNumber(t.awardedAmount),
    nextStep: nextStep(t, podRule),
    createdAt: t.createdAt,
  };
}

/** Same suggestion rule as the booking form's contract list, over the quotes still open to award (2 or more). */
function suggestedQuote(t: TripFull, records: Map<string, CarrierHistory>) {
  const open = t.quotes.filter((q) => q.status === 'QUOTED' && q.amount != null);
  if (open.length < 2) return null;
  return pickSuggested(
    open.map((q) => ({
      id: q.id,
      name: q.carrier.name,
      rate: toNumber(q.amount)!,
      onTimePct: records.get(q.carrierId)?.onTime.pct ?? null,
      warnings: records.get(q.carrierId)?.warnings.length ?? 0,
    })),
  );
}

export function tripDetail(
  t: TripFull,
  activity: { at: Date; actor: string; action: string; text: string }[],
  /** This shipper's own record with each quoted carrier (carrierHistory). */
  records: Map<string, CarrierHistory>,
  policy: {
    podRule: string;
    paymentApprovalAbove: number;
    hardCopyPodForPayment?: boolean;
    paymentTermsDays?: number;
    freeWaitingHours?: number;
  },
) {
  const inv = currentInvoice(t);
  const suggestion = suggestedQuote(t, records);
  return {
    ...tripSummary(t, policy.podRule),
    truck: t.truckNumber ? { number: t.truckNumber, driverName: t.driverName, driverPhone: t.driverPhone } : null,
    eta: t.eta,
    lastLocation: t.lastLocation,
    lastUpdateAt: t.lastUpdateAt,
    delivery: t.deliveredAt
      ? {
          at: t.deliveredAt,
          goodQty: t.goodQty,
          damagedQty: t.damagedQty,
          shortQty: t.shortQty ?? 0,
          remarks: t.deliveryRemarks,
          consigneeRemarks: t.consigneeRemarks,
          confirmedBy: t.deliveryCheckedBy,
          booked: bookedPackages(t.materials),
        }
      : null,
    pod: { ...podState(t, policy.podRule), acceptedAt: t.podAcceptedAt, hardCopyAt: t.podHardCopyAt },
    documents: t.documents
      .filter((d) => !d.isVoid)
      .map((d) => ({
        id: d.id,
        kind: d.kind,
        number: d.number,
        validUntil: d.validUntil,
        fileUrl: d.fileUrl,
        at: d.createdAt,
      })),
    claims: t.claims.map((c) => ({
      id: c.id,
      number: c.number,
      kind: c.kind,
      qty: c.qty,
      unitValue: toNumber(c.unitValue),
      amount: toNumber(c.amount),
      description: c.description,
      status: c.status,
      awaitingHead: c.status === 'AWAITING_HEAD',
      carrierNote: c.carrierNote,
      at: c.createdAt,
    })),
    acceptedClaims: acceptedClaims(t),
    invoice: inv && {
      id: inv.id,
      number: inv.number,
      status: inv.status,
      freight: toNumber(inv.freight),
      detention: toNumber(inv.detention),
      claimDeduction: toNumber(inv.claimDeduction),
      total: toNumber(inv.total),
      dueDate: inv.dueDate,
      queryReason: inv.queryReason,
      approvedAt: inv.approvedAt,
      paidAt: inv.paidAt,
      paymentMode: inv.paymentMode,
      paymentRef: inv.paymentRef,
      receivedAt: inv.createdAt,
      checks: invoiceChecks(t, inv),
      needsApproval: inv.status === 'RECEIVED',
      aboveThreshold: toNumber(inv.total)! > policy.paymentApprovalAbove,
    },
    paymentApprovalAbove: policy.paymentApprovalAbove,
    // Informational only (Rules page): nothing is blocked by these yet.
    hardCopyRequiredBeforePayment: !!policy.hardCopyPodForPayment && !t.podHardCopyAt,
    hardCopyPodForPayment: !!policy.hardCopyPodForPayment,
    paymentTermsDays: policy.paymentTermsDays ?? 30,
    freeWaitingHours: policy.freeWaitingHours ?? 4,
    exception: (() => {
      const x = openException(t);
      return (
        x && {
          id: x.id,
          kind: x.kind,
          description: x.description,
          status: x.status,
          proposal: x.proposal,
          decisionReason: x.decisionReason,
          at: x.createdAt,
        }
      );
    })(),
    delays: t.exceptions
      .filter((x) => x.status === 'NOTICE')
      .map((x) => ({ description: x.description, at: x.createdAt })),
    cancelled: t.cancelledAt ? { at: t.cancelledAt, reason: t.cancelReason } : null,
    pickup: t.pickupAddress && {
      id: t.pickupAddress.id,
      name: t.pickupAddress.name,
      city: t.pickupAddress.city,
      line1: t.pickupAddress.line1,
      party: partyOf(t.pickupAddress),
    },
    drop: t.dropAddress && {
      id: t.dropAddress.id,
      name: t.dropAddress.name,
      city: t.dropAddress.city,
      line1: t.dropAddress.line1,
      party: partyOf(t.dropAddress),
    },
    laneId: t.laneId,
    receiverContact: t.receiverContact,
    consignment: consignmentOf(t),
    deliveryCode: deliveryCodeForShipper(t),
    reference: t.reference,
    notes: t.notes,
    ...(t.budget != null ? { budget: toNumber(t.budget) } : {}),
    quoteDeadline: t.quoteDeadline,
    quotesClosedAt: t.quotesClosedAt,
    noQuotes: noQuotes(t),
    awardedAt: t.awardedAt,
    noCarrierAccepted: noQuotes(t),
    /** The offer list in order: every contract-rate carrier with its fixed rate and where it stands. */
    quotes: t.quotes.map((q) => ({
      id: q.id,
      carrierId: q.carrierId,
      carrier: q.carrier.name,
      carrierStatus: q.carrier.status,
      sequence: q.sequence,
      status: q.status,
      statusLabel: OFFER_LABEL[q.status] ?? q.status,
      amount: toNumber(q.amount),
      offeredAt: q.offeredAt,
      respondBy: q.respondBy,
      answeredAt: q.quotedAt,
      declineReason: q.declineReason,
      isWinner: q.isWinner,
      isContract: q.rateCardLineId != null,
      includes: q.includes,
      truckTypeOffered: q.truckTypeOffered,
      canPickupAt: q.canPickupAt,
      validUntil: q.validUntil,
      transitDays: q.transitDays,
      note: q.note,
      counter: counterOf(q),
      overBudget: t.budget != null && q.amount != null && toNumber(q.amount)! > toNumber(t.budget)!,
      onTimePct: records.get(q.carrierId)?.onTime.pct ?? null,
      onTimeText: records.get(q.carrierId)?.onTimeText ?? NO_HISTORY_TEXT,
      warnings: records.get(q.carrierId)?.warnings.map((w) => w.text) ?? [],
      suggested: suggestion?.id === q.id,
      suggestedReason: suggestion?.id === q.id ? suggestion.reason : null,
    })),
    activity,
  };
}

/**
 * What the shipper may do about sourcing on this trip: broadcast now (a CONTRACT trip closed with no
 * winner, or a BROADCAST trip closed with no prices) and award a QUOTED row (BROADCAST, quotes in).
 */
export function sourcingActions(t: TripFull) {
  const closedOpen = t.status === 'QUOTES_REQUESTED' && !!t.quotesClosedAt && !t.carrierId && !t.cancelledAt;
  const live = ['QUOTES_REQUESTED', 'QUOTES_RECEIVED'].includes(t.status) && !t.carrierId && !t.cancelledAt;
  return {
    // Pickup date cannot change once offers are tied to a sourcing mode: cancel and rebook.
    dateLocked: t.sourcingMode != null,
    /** An award waiting for approval: shown instead of the Award buttons. */
    awardPending: ((): {
      approvalId: string;
      quoteId: string;
      carrier: string | null;
      amount: number | null;
    } | null => {
      const ap = t.approvals[0];
      if (!ap) return null;
      const p = ap.payload as { quoteId: string; amount?: number };
      return {
        approvalId: ap.id,
        quoteId: p.quoteId,
        carrier: t.quotes.find((x) => x.id === p.quoteId)?.carrier.name ?? null,
        amount: p.amount ?? null,
      };
    })(),
    canBroadcast: t.sourcingMode != null && closedOpen,
    canAward:
      t.sourcingMode === 'BROADCAST' && live && t.approvals.length === 0 && t.quotes.some((q) => q.status === 'QUOTED'),
  };
}

/** One line of the trip's activity feed: who did what, in plain words. */
export function toActivityRow(l: AuditLog, users: Map<string, string>) {
  return {
    at: l.createdAt,
    actor: AGENTS[l.actor] ?? users.get(l.actor) ?? (l.actor.startsWith('carrier:') ? 'Carrier' : 'System'),
    action: l.action,
    text:
      (ACTION_TEXT[l.action] ?? (() => l.action))((l.data ?? {}) as Record<string, unknown>) +
      (l.reason && REASON_SHOWN_FOR.includes(l.action) ? ` — “${l.reason}”` : ''),
  };
}
