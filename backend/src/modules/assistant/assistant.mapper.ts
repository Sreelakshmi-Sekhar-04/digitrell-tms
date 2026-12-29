import type { AssistantConversation, AssistantMessage } from '@prisma/client';
import type { listTrips, getTripDetail } from '../trips/trip.service';
import type { ApprovalItem } from '../approvals/approval.types';
import { istDateTime } from '../../utils/date.utils';
import { redact } from './assistant.redact';
import { MAX_LIST_ITEMS, MAX_TOOL_RESULT_CHARS, type MessageRole } from './assistant.constants';

type TripList = Awaited<ReturnType<typeof listTrips>>;
type TripDetail = Awaited<ReturnType<typeof getTripDetail>>['trip'];

// ---------- chat API ----------

export const toConversationView = (c: AssistantConversation) => ({
  id: c.id,
  title: c.title,
  createdAt: c.createdAt,
  updatedAt: c.updatedAt,
});

export const toMessageView = (m: AssistantMessage) => ({
  id: m.id,
  role: m.role as Exclude<MessageRole, 'tool'>,
  content: m.content.replace(/\n?\[(?:form asked|quick):[^\n]*\]\s*$/, ''),
  createdAt: m.createdAt,
});

// ---------- tool results: only what the shipper's own screens show, no ids ----------

export function toTripSearchResult(r: TripList, names: string[] = []) {
  return {
    total: r.total,
    tabCounts: r.counts,
    shown: Math.min(r.trips.length, MAX_LIST_ITEMS),
    trips: r.trips.slice(0, MAX_LIST_ITEMS).map((t) => ({
      number: t.number,
      status: t.status,
      route: `${t.origin ?? '?'} to ${t.destination ?? '?'}`,
      material: redact(t.material, names),
      pickupDate: t.pickupDate,
      carrier: t.carrier,
      amount: t.amount,
      nextStep: t.nextStep,
    })),
  };
}

/** `people` are the names to hide: the shipper's and carriers' users. The trip's driver is added here. */
export function toTripBrief(t: TripDetail, people: string[] = []) {
  const names = t.truck?.driverName ? [...people, t.truck.driverName] : people;
  return {
    number: t.number,
    status: t.status,
    route: `${t.origin ?? '?'} to ${t.destination ?? '?'}`,
    material: redact(t.material, names),
    weightTonnes: t.weightTonnes,
    truckType: t.truckType,
    pickupDate: t.pickupDate,
    carrier: t.carrier,
    amount: t.amount,
    nextStep: t.nextStep,
    truckNumber: t.truck?.number ?? null,
    expectedDeliveryAt: t.expectedDeliveryAt,
    eta: t.eta,
    lastLocation: redact(t.lastLocation, names),
    pod: t.pod,
    invoice: t.invoice && {
      number: t.invoice.number,
      status: t.invoice.status,
      freight: t.invoice.freight,
      detention: t.invoice.detention,
      claimDeduction: t.invoice.claimDeduction,
      total: t.invoice.total,
      dueDate: t.invoice.dueDate,
      queryReason: redact(t.invoice.queryReason, names),
      paidAt: t.invoice.paidAt,
    },
    claims: t.claims.map((c) => ({ number: c.number, kind: c.kind, amount: c.amount, status: c.status })),
    exception: t.exception && {
      kind: t.exception.kind,
      description: redact(t.exception.description, names),
      status: t.exception.status,
    },
    cancelled: t.cancelled,
    recentActivity: t.activity.slice(0, 5).map((a) => ({ at: a.at, text: redact(a.text, names) })),
  };
}

export function toQuoteList(t: TripDetail, names: string[] = []) {
  return {
    trip: t.number,
    status: t.status,
    quoteDeadline: t.quoteDeadline,
    noCarrierAccepted: t.noCarrierAccepted,
    // What the user can do next: switch to Broadcast once offers closed with no winner, or award a quote they name.
    sourcingMode: t.sourcingMode,
    canBroadcast: t.canBroadcast,
    canAward: t.canAward,
    awardWaitingForApproval: t.awardPending ? { carrier: t.awardPending.carrier, amount: t.awardPending.amount } : null,
    offers: t.quotes.slice(0, MAX_LIST_ITEMS).map((q) => ({
      carrier: q.carrier,
      order: q.sequence,
      status: q.statusLabel,
      amount: q.amount,
      respondBy: q.respondBy,
      answeredAt: q.answeredAt,
      declineReason: redact(q.declineReason, names),
      isWinner: q.isWinner,
    })),
  };
}

export function toApprovalList(items: ApprovalItem[], names: string[] = []) {
  return {
    count: items.length,
    approvals: items.slice(0, MAX_LIST_ITEMS).map((a) => ({
      kind: a.kindLabel,
      trip: a.ref,
      summary: redact(a.summary, names),
      reason: redact(a.reason, names),
      amount: a.amount,
      quoted: a.quoted,
      asked: a.asked,
      waitingSince: a.createdAt,
    })),
  };
}

const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;
/** Stored dates (midnight UTC) as YYYY-MM-DD and instants as India time, so the model never converts a time itself. */
const indiaTime = (_key: string, v: unknown) =>
  typeof v !== 'string' || !INSTANT.test(v) ? v : /T00:00:00(\.0+)?Z$/.test(v) ? v.slice(0, 10) : istDateTime(v);

/** JSON text for the model, cut to a safe size. */
export function toToolText(value: unknown): string {
  const text = JSON.stringify(value, indiaTime);
  return text.length <= MAX_TOOL_RESULT_CHARS
    ? text
    : JSON.stringify({ truncated: true, partial: text.slice(0, MAX_TOOL_RESULT_CHARS) });
}
