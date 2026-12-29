import { api } from '@/lib/api';
import { rupees } from '@/utils/format.utils';
import { shortName } from '@/utils/assistant-guide.assign';
import { timeIST } from '@/utils/date.utils';
import { loadOptions } from '@/utils/assistant-guide.carrier';
import type { GuideBlock, GuideOption } from '@/types/assistant.types';
import type { LoadDetail, LoadSummary } from '@/types/carrier.types';
import type { NotificationItem } from '@/types/notification.types';
import type { SessionUser } from '@/types/auth.types';

/** Notification kinds that are a load offer for this carrier. */
export const OFFER_KINDS = ['LOAD_OFFER', 'OFFER_EXTENDED'];
/** Older unread offers stay in the bell only; pop-ups and chat messages are for offers that just arrived. */
export const FRESH_MS = 10 * 60_000;
export const FEED_EVENT = 'dtms:notifications';

/** New offers in a feed that were not shown yet under this storage key (they are remembered at once). */
export function takeFreshOffers(items: NotificationItem[], storageKey: string): NotificationItem[] {
  let seen: string[] = [];
  try {
    seen = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
  } catch {
    /* start fresh */
  }
  const fresh = items.filter(
    (n) =>
      !n.read &&
      OFFER_KINDS.includes(n.kind) &&
      n.tripId &&
      !seen.includes(n.id) &&
      Date.now() - +new Date(n.createdAt) < FRESH_MS,
  );
  if (fresh.length) {
    try {
      localStorage.setItem(storageKey, JSON.stringify([...seen, ...fresh.map((n) => n.id)].slice(-200)));
    } catch {
      /* storage blocked: may show again after a refresh */
    }
  }
  return fresh;
}

const day = (iso: string) =>
  new Date(iso)
    .toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })
    .replace(/^(\w+),? /, '$1 ')
    .replace(',', '');

/** The ids of the shipments this carrier can see now; one request shared by the offers of one poll. */
let asking: Promise<Set<string>> | null = null;
const visibleLoads = () =>
  (asking ??= api<{ loads: LoadSummary[] }>('/carrier/loads?group=all')
    .then((r) => new Set(r.loads.map((l) => l.id)))
    .finally(() => (asking = null)));

/**
 * The assistant message for a new offer, short: the shipment, route, day, this carrier's own rate (never a budget or
 * other carriers), the reply time, and the free truck and driver. Null when the offer is no longer open.
 */
export async function offerMessage(
  n: NotificationItem,
  user: SessionUser | null,
): Promise<{ content: string; line: string; ref: string; guide: GuideBlock } | null> {
  // An offer can leave without a notice (the shipper changed the pickup date, so offers restart): the notification
  // stays, and asking for that shipment would only be refused.
  if (!(await visibleLoads()).has(n.tripId!)) return null;
  const { load: l } = await api<{ load: LoadDetail }>(`/carrier/loads/${encodeURIComponent(n.tripId!)}`);
  if (l.panel !== 'offer' || !l.offer) return null;
  const quote = l.offer.action === 'QUOTE';
  const date = l.reportingAt ?? l.pickupDate;
  const route = `${l.origin ?? '—'} → ${l.destination ?? '—'}`;
  const lead = n.kind === 'OFFER_EXTENDED' ? 'More time for' : quote ? 'Quote request' : 'New load';
  const head = [
    `${lead} **${l.number}**`,
    route,
    date ? day(date) : '',
    l.expectedDeliveryAt ? `deliver by ${day(l.expectedDeliveryAt)}, ${timeIST(l.expectedDeliveryAt)}` : '',
    !quote && l.amount != null ? `**${rupees(l.amount)}**` : '',
    l.respondBy ? `reply by ${timeIST(l.respondBy)}` : '',
  ].filter(Boolean);
  const s = l.offer.suggested;
  const free = s ? `Free: **${s.truckNumber}** + **${shortName(s.driverName)}**` : l.offer.noSuggestion?.message ?? 'No free truck or driver that day';
  const options = loadOptions(l, user).filter((o) => /^Accept/.test(o.label)).map((o): GuideOption => ({ ...o, label: 'Accept' }));
  options.push({ label: 'View', intent: { kind: 'cLoad', id: l.id } });
  return {
    ref: l.number,
    line: `**${l.number}** · ${route}${!quote && l.amount != null ? ` · **${rupees(l.amount)}**` : ''}`,
    content: `${head.join(' · ')}\n${free}`,
    guide: {
      visible: 3,
      options,
      ...(quote && l.offer
        ? { links: [{ label: 'Send rate', href: `/carrier/shipments/${encodeURIComponent(l.id)}`, primary: true }] }
        : {}),
    },
  };
}
