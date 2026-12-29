import { ApiError, api } from '@/lib/api';
import { hasRole } from '@/utils/carrier.utils';
import { loadOptions } from '@/utils/assistant-guide.carrier';
import { assignStep } from '@/utils/assistant-guide.assign';
import { OFFER_KINDS, offerMessage } from '@/utils/assistant-offer.carrier';
import { CARRIER_CAN } from '@/constants/assistant.constants';
import { rupees } from '@/utils/format.utils';
import { carrierDocs, carrierReceipts, kindOf, shipperDocs } from '@/utils/assistant-docs.utils';
import type { ChatDoc, GuideBlock, GuideOption } from '@/types/assistant.types';
import type { LoadDetail } from '@/types/carrier.types';
import type { NotificationItem } from '@/types/notification.types';
import type { SessionUser } from '@/types/auth.types';
import type { TripDetail } from '@/types/trip.types';

/**
 * Every in-app notification as ONE short line in the chat (the key fact in bold) with at most one main decision chip
 * and View. One table: kind -> line and, where the user must act and an assistant action already exists, the decision.
 * A shipper decision opens the action's own confirm card; secondary choices (Pass, Query, Extend) are on that card or
 * in View. Texts come from the notification title and the trip the user may already see.
 */
export const SEEN_KEY = 'dtms:offer-chat';
/** On first load only unread notifications from the last day are told; read ones never. */
export const NOTIFY_WINDOW_MS = 24 * 3600_000;
/** At most this many notifications are told per poll (the rest stay in the bell). */
export const MAX_PER_POLL = 40;
/** More than this many in one poll become one grouped message. */
export const GROUP_OVER = 2;
/** A group shows this many lines; the rest open in place with Show all. */
export const GROUP_SHOWN = 5;
const LINE_MAX = 60;

/** New unread notifications of the last 24 h not told before under this key (remembered at once). */
export function takeFresh(items: NotificationItem[], storageKey: string): NotificationItem[] {
  let seen: string[] = [];
  try {
    seen = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
  } catch {
    /* start fresh */
  }
  // An offer withdrawn since is not news any more (its own "withdrawn" notice is).
  const gone = new Set(items.filter((n) => n.kind === 'OFFER_WITHDRAWN').map((n) => n.tripId));
  const over = (n: NotificationItem) => OFFER_KINDS.includes(n.kind) && gone.has(n.tripId);
  const fresh = items.filter((n) => !n.read && !over(n) && !seen.includes(n.id) && Date.now() - +new Date(n.createdAt) < NOTIFY_WINDOW_MS);
  if (fresh.length) {
    try {
      localStorage.setItem(storageKey, JSON.stringify([...seen, ...fresh.map((n) => n.id)].slice(-300)));
    } catch {
      /* storage blocked: may show again after a refresh */
    }
  }
  return fresh;
}

/** One notification, ready to show alone or as a line of a group. */
export interface NotifyItem {
  /** Shipment number (or a short title): tells grouped chips apart. */
  ref: string;
  /** The message when shown alone (one line; an offer or an assign step adds a second). */
  content: string;
  /** The one line used in a group. */
  line: string;
  /** 0 = a decision with a deadline, 1 = another decision, 2 = information only. */
  rank: 0 | 1 | 2;
  at: number;
  /** The decision chips when alone (the first is the main one, the only one in a group). */
  chips: GuideOption[];
  view: GuideOption;
  links?: GuideBlock['links'];
  /** The document this notice is about (LR issued, POD uploaded, invoice sent, receipt added), with View and Download. */
  docs?: ChatDoc[];
}

const NUMBER_RE = /\b[A-Z]{2,5}-[\w-]*\d[\w-]*\b/;
const bold = (s: string) => s.replace(/₹[\d,.]+(?: ?[LK])?/g, (m) => `**${m}**`).replace(/\b[A-Z]{2,5}-[\w-]*\d[\w-]*\b/g, (m) => `**${m}**`);
/** The title cut to one short line (cut before bolding so the markers stay whole). */
const cut = (s: string) => bold(s.length > LINE_MAX ? `${s.slice(0, LINE_MAX - 1).trimEnd()}…` : s);

type Who = SessionUser | null;
interface Decided {
  chips: GuideOption[];
  line?: string;
  content?: string;
  ref?: string;
}
interface Spec {
  line?: (n: NotificationItem, no: string) => string;
  decide?: (n: NotificationItem, user: Who) => Promise<Decided | null>;
}

/** A chip with a short label; `said` (it names the carrier) is what the action sees the user say. */
const prep = (label: string, said: string, kind: string, args: Record<string, string | number | boolean>): GuideOption => ({
  label,
  intent: { kind: 'cPrepare', label: said, action: { kind, args } },
});
const getTrip = (id: string) => api<{ trip: TripDetail }>(`/trips/${encodeURIComponent(id)}`).then((r) => r.trip);
const getLoad = (id: string) => api<{ load: LoadDetail }>(`/carrier/loads/${encodeURIComponent(id)}`).then((r) => r.load);
/** Shipper roles that may approve money (the server checks the approval limit again at Confirm). */
const canApproveMoney = (u: Who) => !!u && u.role !== 'BOOKING_EXECUTIVE';
const amountOf = (title: string) => title.match(/₹[\d,.]+(?: ?[LK])?/)?.[0];

/** Shipper: one quote came in: Award that carrier (the tap names them). */
const shipperQuote = async (n: NotificationItem): Promise<Decided | null> => {
  if (!n.tripId) return null;
  const t = await getTrip(n.tripId);
  const who = /^(.+?) (?:quoted|revised their quote on)/.exec(n.title)?.[1];
  const q = who ? t.quotes.find((x) => x.status === 'QUOTED' && x.amount != null && x.carrier === who) : undefined;
  const price = q?.amount != null ? rupees(q.amount) : amountOf(n.title);
  return {
    ref: t.number,
    line: `**${t.number}** · ${who ?? 'a carrier'} quoted${price ? ` **${price}**` : ''}`,
    chips: t.canAward && q ? [prep('Award', `Award ${q.carrier} for ${t.number}`, 'AWARD_QUOTE', { trip: t.number, carrier: q.carrier })] : [],
  };
};

/** Shipper: the quote round closed: how many and the lowest; picking one is done in View (the assistant never picks). */
const shipperQuotes = async (n: NotificationItem): Promise<Decided | null> => {
  if (!n.tripId) return null;
  const t = await getTrip(n.tripId);
  const open = t.quotes.filter((q) => q.status === 'QUOTED' && q.amount != null);
  const low = open.length ? Math.min(...open.map((q) => q.amount as number)) : null;
  return { ref: t.number, chips: [], line: `**${t.number}** · ${open.length} ${open.length === 1 ? 'quote' : 'quotes'} in${low != null ? ` · lowest **${rupees(low)}**` : ''}` };
};

/** Shipper: nobody accepted or quoted: ask every eligible carrier, if the shipment can still be broadcast. */
const shipperBroadcast = async (n: NotificationItem): Promise<Decided | null> => {
  if (!n.tripId) return null;
  const t = await getTrip(n.tripId);
  const open = t.canBroadcast && t.sourcingMode !== 'BROADCAST';
  return { ref: t.number, line: `**${t.number}** · no carrier took it`, chips: open ? [prep('Broadcast', `Ask all carriers for quotes on ${t.number}`, 'BROADCAST_NOW', { trip: t.number })] : [] };
};

/** Shipper: the carrier's invoice waits for approval. */
const shipperInvoice = async (n: NotificationItem, u: Who): Promise<Decided | null> => {
  if (!n.tripId) return null;
  const t = await getTrip(n.tripId);
  const inv = t.invoice;
  const open = inv?.status === 'RECEIVED' && canApproveMoney(u);
  return {
    ref: t.number,
    line: `**${t.number}** · invoice ${inv?.status === 'RECEIVED' ? 'to approve' : 'reminder'}${inv ? ` · **${rupees(inv.total)}**` : ''}`,
    chips: open ? [prep('Approve', `Approve invoice for ${t.number}`, 'APPROVE_INVOICE', { trip: t.number })] : [],
  };
};

/** Carrier: the order was won: the assign step at once, with the suggested pair named. */
const carrierWon = async (n: NotificationItem, u: Who): Promise<Decided | null> => {
  if (!n.tripId) return null;
  const l = await getLoad(n.tripId);
  const step = assignStep(l, u);
  if (!step) return { ref: l.number, chips: [] };
  return { ref: l.number, content: step.content, line: step.content.split('\n')[0]!, chips: step.guide?.options ?? [] };
};

/** Carrier: the decision the load's own stage offers (the same list as the guided chat), reduced to the main one. */
const carrierLoad = (want: RegExp, label: string) => async (n: NotificationItem, u: Who): Promise<Decided | null> => {
  if (!n.tripId) return null;
  const l = await getLoad(n.tripId);
  const o = loadOptions(l, u).find((x) => want.test(x.label));
  return { ref: l.number, chips: o ? [{ ...o, label }] : [] };
};

const SHIPPER: Record<string, Spec> = {
  QUOTE_RECEIVED: { decide: shipperQuote },
  QUOTES_RECEIVED: { decide: shipperQuotes },
  OFFERS_EXHAUSTED: { decide: shipperBroadcast },
  PAYMENT_REMINDER: { decide: shipperInvoice },
  INVOICE_RECEIVED: { decide: shipperInvoice },
  AWARD_APPROVAL: { line: (n, no) => `**${no}** · award to approve${amountOf(n.title) ? ` · **${amountOf(n.title)}**` : ''}` },
};
const CARRIER: Record<string, Spec> = {
  OFFER_ACCEPTED: { decide: carrierWon, line: (n, no) => `**${no}** won${amountOf(n.title) ? ` · **${amountOf(n.title)}**` : ''}` },
  CLAIM_RAISED: { decide: carrierLoad(/^Accept claim/, 'Accept claim'), line: (n, no) => `**${no}** claim raised${amountOf(n.title) ? ` · **${amountOf(n.title)}**` : ''}` },
  INVOICE_QUERIED: { decide: carrierLoad(/corrected invoice/i, 'Send invoice'), line: (_n, no) => `**${no}** invoice queried` },
};

/** Kinds with a main decision in the chat, by workspace (for the report and the tests). */
export const DECISION_KINDS = {
  SHIPPER: ['QUOTE_RECEIVED (Award)', 'OFFERS_EXHAUSTED (Broadcast)', 'PAYMENT_REMINDER (Approve)'],
  CARRIER: ['LOAD_OFFER, OFFER_EXTENDED (Accept)', 'OFFER_ACCEPTED (Assign)', 'CLAIM_RAISED (Accept claim)', 'INVOICE_QUERIED (Send invoice)'],
};

/** The kind of document a notice brings, by workspace. */
const DOC_NOTICE: Record<'SHIPPER' | 'CARRIER', Record<string, string>> = {
  SHIPPER: { LR_ISSUED: 'LR', LR_REISSUED: 'LR', POD_UPLOADED: 'POD', INVOICE_RECEIVED: 'INVOICE', DELIVERED: 'PHOTO' },
  CARRIER: { DRIVER_UPDATE: 'POD', DRIVER_EXPENSE_ADDED: 'RECEIPT' },
};

/** The documents a notification is about, read with the user's own access (empty when there is nothing to open). */
async function noticeDocs(n: NotificationItem, carrier: boolean, user: Who): Promise<ChatDoc[]> {
  const kind = DOC_NOTICE[carrier ? 'CARRIER' : 'SHIPPER'][n.kind];
  if (!kind || !n.tripId) return [];
  if (!carrier) return shipperDocs(await getTrip(n.tripId)).filter((d) => kindOf(d) === kind);
  const l = await getLoad(n.tripId);
  const bill = !!user && hasRole(user, ...CARRIER_CAN.bill);
  const docs = carrierDocs(l, kind === 'RECEIPT' ? await carrierReceipts(l.number) : [], bill);
  const mine = docs.filter((d) => kindOf(d) === kind);
  return kind === 'RECEIPT' ? mine.slice(-1) : mine;
}

/** The message for one notification, or null when it is not worth saying (an offer that is no longer open). */
export async function notifyItem(n: NotificationItem, user: Who): Promise<NotifyItem | null> {
  const carrier = user?.companyType === 'CARRIER';
  const at = +new Date(n.createdAt);
  const view: GuideOption = {
    label: 'View',
    intent: n.tripId ? (carrier ? { kind: 'cLoad', id: n.tripId } : { kind: 'shipment', id: n.tripId }) : carrier ? { kind: 'cShipments' } : { kind: 'shipments' },
  };
  if (carrier && OFFER_KINDS.includes(n.kind) && n.tripId) {
    const m = await offerMessage(n, user).catch((e) => {
      if (e instanceof ApiError && e.status === 404) return null; // another carrier took it: the offer is gone
      throw e;
    });
    if (!m) return null;
    const accept = (m.guide.options ?? []).filter((o) => o.label === 'Accept');
    return { ref: m.ref, content: m.content, line: m.line, rank: 0, at, chips: accept, view, links: m.guide.links };
  }
  const docs = await noticeDocs(n, carrier, user).catch(() => []);
  const spec = (carrier ? CARRIER : SHIPPER)[n.kind];
  const no = NUMBER_RE.exec(n.title)?.[0] ?? '';
  let d: Decided | null = null;
  if (spec?.decide) {
    try {
      d = await spec.decide(n, user);
    } catch {
      d = null; // the shipment cannot be read now: still say it, with View only
    }
  }
  const line = d?.line ?? (spec?.line ? spec.line(n, no) : cut(n.title));
  return { ref: d?.ref ?? (no || n.title.slice(0, 20)), content: d?.content ?? line, line, rank: d?.chips.length ? 1 : 2, at, chips: d?.chips ?? [], view, ...(docs.length ? { docs } : {}) };
}

const tag = (o: GuideOption, ref: string): GuideOption => ({ ...o, label: `${o.label} ${ref}` });
const chipsOf = (it: NotifyItem): GuideOption[] => [...it.chips.slice(0, 1).map((c) => tag(c, it.ref)), tag(it.view, it.ref)];
/** Two updates on one shipment would repeat its chips; the chips are told apart by label, so keep the first. */
const unique = (options: GuideOption[]) => options.filter((o, i) => options.findIndex((x) => x.label === o.label) === i);
const order = (a: NotifyItem, b: NotifyItem) => a.rank - b.rank || b.at - a.at;

/** A message with one line and its small chips. */
export function singleMessage(it: NotifyItem): { content: string; guide: GuideBlock } {
  return {
    content: it.content,
    guide: { visible: 3, options: [...it.chips, it.view], ...(it.links && !it.chips.length ? { links: it.links } : {}), ...(it.docs ? { docs: it.docs } : {}) },
  };
}

/**
 * One message for several: "**N updates**", the most urgent first (deadline decisions, then decisions, then the rest),
 * five lines at most with the information-only ones folded into one line, and Show all, which opens in place.
 */
export function groupMessage(all: NotifyItem[], id: string): { content: string; guide: GuideBlock } {
  const items = [...all].sort(order);
  const head = `**${items.length} updates**`;
  const act = items.filter((i) => i.rank < 2);
  const info = items.filter((i) => i.rank === 2);
  const shown = act.slice(0, GROUP_SHOWN);
  const single = info.length === 1 && shown.length < GROUP_SHOWN ? info : [];
  const folded = single.length ? [] : info.length && shown.length < GROUP_SHOWN ? info : [];
  const lines = [...shown, ...single].map((i) => `• ${i.line}`);
  if (folded.length) lines.push(`• **${folded.length}** shipments updated`);
  const options = unique([...shown, ...single].flatMap(chipsOf));
  if (folded.length) options.push({ label: 'View', intent: folded[0]!.view.intent.kind === 'cLoad' ? { kind: 'cShipments' } : { kind: 'shipments' } });
  const everything = shown.length + single.length + folded.length === items.length && !folded.length;
  const full: GuideBlock = { visible: items.length * 2, options: unique(items.flatMap(chipsOf)) };
  if (!everything && items.length > shown.length + single.length)
    options.push({
      label: `Show all (${items.length})`,
      intent: { kind: 'expand', msg: id, content: `${head}\n${items.map((i) => `• ${i.line}`).join('\n')}`, guide: full },
    });
  return { content: `${head}\n${lines.join('\n')}`, guide: { visible: options.length, options } };
}
