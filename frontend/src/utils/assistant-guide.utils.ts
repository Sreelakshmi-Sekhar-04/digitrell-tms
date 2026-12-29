import { ApiError, api } from '@/lib/api';
import { dateShort, dateTimeIST } from '@/utils/date.utils';
import { rupees, tonnes } from '@/utils/format.utils';
import { TRIP_TABS } from '@/constants/trip.constants';
import { ANY_TRUCK } from '@/hooks/useVehicleTypes';
import {
  ASSISTANT_STARTERS,
  CARRIER_ASSISTANT_STARTERS,
  GUIDE_LIST_LIMIT,
  GUIDE_MENU,
} from '@/constants/assistant.constants';
import type { ActionStatus, AssistantAction, AssistantForm, GuideBlock, GuideIntent, GuideOption, GuideRecord } from '@/types/assistant.types';
import type { TripDetail, TripListRes, TripSummary } from '@/types/trip.types';
import type { Carrier, Lane } from '@/types/master.types';
import type { SessionUser } from '@/types/auth.types';
import { carrierPendingLabel, runCarrierIntent } from '@/utils/assistant-guide.carrier';
import { shipperDocsStep } from '@/utils/assistant-docs.reply';
import { shipperDocs } from '@/utils/assistant-docs.utils';

/** Who the guided chat is for: the workspace picks the menu and steps, the user's roles pick the options. */
export interface GuideEnv {
  carrier: boolean;
  user: SessionUser | null;
}

/**
 * The guided chat's steps. Each click runs one of these against the APIs the pages already use (same company
 * scoping and role checks); nothing here is invented or hard-coded data. A step returns the reply to show.
 */
export interface GuideReply {
  /** The shipment this reply is about (the By shipment view groups it there). */
  tripId?: string;
  trip?: { number: string };
  content: string;
  guide?: GuideBlock;
  form?: AssistantForm;
}

/** What the user sees in their own bubble for a click. */
export function intentLabel(intent: GuideIntent, fallback: string): string {
  if (intent.kind === 'search') return intent.q;
  return fallback;
}

/** While a step loads: what it is looking up. */
export function pendingLabel(intent: GuideIntent): string {
  const carrier = carrierPendingLabel(intent);
  if (carrier) return carrier;
  switch (intent.kind) {
    case 'book':
      return 'Getting your addresses and truck types…';
    case 'track':
    case 'search':
    case 'shipments':
    case 'shipmentList':
    case 'bookings':
    case 'exceptions':
      return 'Looking up your shipments…';
    case 'shipment':
      return 'Getting the latest status…';
    case 'carriers':
    case 'carrierList':
    case 'carrier':
      return 'Looking up your carriers…';
    case 'lanes':
    case 'lane':
      return 'Looking up your lanes…';
    default:
      return 'One moment…';
  }
}

export const MENU_NAV: GuideOption = { label: 'Main menu', intent: { kind: 'menu' } };
const back = (label: string, intent: GuideIntent): GuideOption => ({ label: `← ${label}`, intent });
const trackBack = back('Track a shipment', { kind: 'track' });

const tripRecord = (t: TripSummary): GuideRecord => ({
  id: t.id,
  title: t.number,
  subtitle: [t.origin, t.destination].filter(Boolean).join(' → ') || undefined,
  meta: [t.carrier ?? 'No carrier yet', t.pickupDate ? `Pickup ${dateShort(t.pickupDate)}` : '', t.nextStep]
    .filter(Boolean)
    .join(' · '),
  status: t.status,
  intent: { kind: 'shipment', id: t.id },
});

const tripsPath = (q: Record<string, string>) => `/trips?${new URLSearchParams({ days: '0', ...q })}`;

/** Records plus "showing N of M" so long lists stay short in the chat. */
function listText(total: number, shown: number, noun: string) {
  const n = total === 1 ? noun.replace(/^(\w+)s\b/, '$1') : noun;
  return total > shown
    ? `Here are the latest ${shown} of ${total} ${n}.`
    : `Here ${total === 1 ? 'is' : 'are'} ${total} ${n}.`;
}

async function shipmentList(
  intent: Extract<GuideIntent, { kind: 'shipmentList' }>,
  parent: GuideOption,
): Promise<GuideReply> {
  const query: Record<string, string> = intent.view ? { view: intent.view } : { tab: intent.tab ?? 'all' };
  const res = await api<TripListRes>(tripsPath(query));
  // An API without the waiting tab answers with every shipment: keep only those still finding a carrier.
  if (intent.tab === 'waiting') {
    const waiting = res.trips.filter((t) => t.group === 'waiting');
    if (waiting.length !== res.trips.length) Object.assign(res, { trips: waiting, total: waiting.length });
  }
  const page = intent.view
    ? `/shipments?view=${encodeURIComponent(intent.view)}`
    : intent.tab && intent.tab !== 'all' && intent.tab !== 'waiting'
      ? `/shipments?tab=${encodeURIComponent(intent.tab)}`
      : '/shipments';
  if (!res.trips.length)
    return {
      content: `You have no shipments in ${intent.label.toLowerCase()} right now. Would you like to book one?`,
      guide: { options: [{ label: 'Book a shipment', intent: { kind: 'book' } }], nav: [parent, MENU_NAV] },
    };
  const shown = res.trips.slice(0, GUIDE_LIST_LIMIT);
  return {
    content: `${intent.label === 'All' ? 'All shipments' : intent.label}: ${listText(res.total, shown.length, 'shipments').toLowerCase()} Tap one to see where it is.`,
    guide: {
      records: shown.map(tripRecord),
      links: [{ label: intent.label === 'All' ? 'Open Shipments' : `Open ${intent.label} in Shipments`, href: page }],
      nav: [parent, MENU_NAV],
    },
  };
}

async function shipmentDetail(id: string): Promise<GuideReply> {
  const { trip } = await api<{ trip: TripDetail }>(`/trips/${encodeURIComponent(id)}`);
  const lines: { label: string; value: string }[] = [];
  const add = (label: string, value: string | null | undefined) => value && lines.push({ label, value });
  add(
    'Route',
    [
      trip.pickup ? `${trip.pickup.name}, ${trip.pickup.city}` : trip.origin,
      trip.drop ? `${trip.drop.name}, ${trip.drop.city}` : trip.destination,
    ]
      .filter(Boolean)
      .join(' → '),
  );
  add('Carrier', trip.carrier ?? 'Not assigned yet');
  add('Truck', trip.truck ? [trip.truck.number, trip.truck.driverName].filter(Boolean).join(' · ') : trip.truckType);
  add('Pickup date', trip.pickupDate ? dateShort(trip.pickupDate) : null);
  add(
    'Material',
    [trip.material, trip.weightTonnes != null ? tonnes(trip.weightTonnes) : ''].filter(Boolean).join(' · '),
  );
  add('ETA', trip.eta ? dateTimeIST(trip.eta) : null);
  add(
    'Last location',
    trip.lastLocation ? `${trip.lastLocation}${trip.lastUpdateAt ? ` (${dateTimeIST(trip.lastUpdateAt)})` : ''}` : null,
  );
  add('Amount', trip.amount != null ? rupees(trip.amount) : null);
  add('Next step', trip.nextStep);
  const nDocs = shipperDocs(trip).length;
  return {
    content: `Here's the latest on ${trip.number}.`,
    guide: {
      detail: { title: trip.number, status: trip.status, lines },
      ...(nDocs ? { options: [{ label: 'Documents', hint: String(nDocs), intent: { kind: 'docs', id: trip.id } as GuideIntent }] } : {}),
      links: [{ label: 'Open shipment details', href: `/shipments/${encodeURIComponent(trip.id)}`, primary: true }],
      nav: [trackBack, MENU_NAV],
    },
  };
}

async function search(q: string): Promise<GuideReply> {
  const res = await api<TripListRes>(tripsPath({ tab: 'all', q }));
  if (!res.trips.length)
    return {
      content: `I couldn't find a shipment for “${q}”. Try the shipment number, like SH-1042, or a reference or city.`,
      guide: {
        search: { placeholder: 'Shipment number, reference or city', target: 'shipment' },
        options: [{ label: 'Ask the assistant instead', intent: { kind: 'ask', text: q } }, { label: 'View shipments', intent: { kind: 'shipments' } }],
        nav: [trackBack, MENU_NAV],
      },
    };
  // One exact number match: go straight to its status.
  const exact = res.trips.find((t) => t.number.toLowerCase() === q.trim().toLowerCase());
  if (exact) return shipmentDetail(exact.id);
  const shown = res.trips.slice(0, GUIDE_LIST_LIMIT);
  return {
    content: `${listText(res.total, shown.length, `shipments matching “${q}”`)} Which one do you mean?`,
    guide: {
      records: shown.map(tripRecord),
      links: [{ label: 'See all matches in Shipments', href: `/shipments?q=${encodeURIComponent(q)}&days=all` }],
      nav: [trackBack, MENU_NAV],
    },
  };
}

async function track(): Promise<GuideReply> {
  const res = await api<TripListRes>(tripsPath({ tab: 'transit' }));
  const shown = res.trips.slice(0, GUIDE_LIST_LIMIT);
  return {
    content: shown.length
      ? `${listText(res.total, shown.length, 'shipments on the road')} Tap one, or type a shipment number.`
      : "Nothing is on the road right now. You can type a shipment number to look one up, or see all your shipments.",
    guide: {
      records: shown.map(tripRecord),
      search: { placeholder: 'Shipment number, reference or city', target: 'shipment' },
      ...(shown.length ? {} : { options: [{ label: 'View shipments', intent: { kind: 'shipments' } }, { label: 'Book a shipment', intent: { kind: 'book' } }] }),
      nav: [MENU_NAV],
    },
  };
}

async function shipmentsMenu(): Promise<GuideReply> {
  const res = await api<TripListRes>(tripsPath({ tab: 'all' }));
  return {
    content: 'Sure! Which shipments would you like to see?',
    guide: {
      options: TRIP_TABS.map((t) => ({
        label: t.label,
        hint: String(res.counts[t.id] ?? 0),
        intent: { kind: 'shipmentList', tab: t.id, label: t.label },
      })),
      nav: [MENU_NAV],
    },
  };
}

const EXCEPTION_VIEWS: { view?: string; tab?: string; label: string }[] = [
  { view: 'exceptions', label: 'Shipment exceptions' },
  { view: 'delayed', label: 'Delayed' },
  { view: 'at_risk', label: 'At risk' },
  { tab: 'action', label: 'Needs action' },
  { view: 'pods_pending', label: 'PODs to review' },
];

function exceptionsMenu(): GuideReply {
  return {
    content: 'Which problems would you like to look at?',
    guide: {
      options: EXCEPTION_VIEWS.map((e) => ({
        label: e.label,
        intent: { kind: 'shipmentList', ...e, from: 'exceptions' },
      })),
      nav: [MENU_NAV],
    },
  };
}

async function bookingsMenu(): Promise<GuideReply> {
  const [waiting, action] = await Promise.all([
    api<TripListRes>(tripsPath({ tab: 'waiting' })),
    api<TripListRes>(tripsPath({ tab: 'action' })),
  ]);
  return {
    content: 'Here is where your bookings stand. Which ones would you like to see? You can award, extend or cancel from each shipment’s page.',
    guide: {
      options: [
        {
          label: 'Finding a carrier',
          hint: String(waiting.total),
          intent: { kind: 'shipmentList', tab: 'waiting', label: 'Finding a carrier', from: 'bookings' },
        },
        {
          label: 'Needs action',
          hint: String(action.counts.action ?? action.total),
          intent: { kind: 'shipmentList', tab: 'action', label: 'Needs action', from: 'bookings' },
        },
        { label: 'Book a shipment', intent: { kind: 'book' } },
      ],
      nav: [MENU_NAV],
    },
  };
}

function carriersMenu(): GuideReply {
  return {
    content: 'Happy to help. How would you like to look for a carrier?',
    guide: {
      options: [
        { label: 'By route (lanes)', intent: { kind: 'lanes' } },
        { label: 'Browse carriers', intent: { kind: 'carrierList' } },
      ],
      nav: [MENU_NAV],
    },
  };
}

const carrierBack = back('Find a carrier', { kind: 'carriers' });
const STATUS_WORD: Record<string, string> = {
  ACTIVE: 'Active',
  INVITED: 'Invited',
  BLOCKED: 'Blocked',
  SUSPENDED: 'Suspended',
};
const statusWord = (c: Pick<Carrier, 'status' | 'joinState'>) =>
  c.joinState === 'AWAITING_APPROVAL' ? 'Waiting for approval' : (STATUS_WORD[c.status] ?? c.status);

async function carrierList(q?: string): Promise<GuideReply> {
  const { carriers } = await api<{ carriers: Carrier[] }>('/carriers');
  const needle = (q ?? '').trim().toLowerCase();
  const found = needle
    ? carriers.filter((c) => `${c.name} ${c.city ?? ''}`.toLowerCase().includes(needle))
    : carriers.filter((c) => c.isActive);
  if (!found.length)
    return {
      content: needle ? `I couldn't find a carrier for “${q}”. Try another name or city, or add one in Master data.` : 'You have no active carriers yet. You can add one in Master data.',
      guide: {
        search: { placeholder: 'Carrier name or city', target: 'carrier' },
        links: [{ label: 'Open carriers in Master data', href: '/masters?tab=carriers', primary: true }],
        nav: [carrierBack, MENU_NAV],
      },
    };
  const shown = found.slice(0, GUIDE_LIST_LIMIT);
  return {
    content: `${listText(found.length, shown.length, needle ? `carriers matching “${q}”` : 'active carriers')} Tap one, or type a name.`,
    guide: {
      records: shown.map((c) => ({
        id: c.id,
        title: c.name,
        subtitle: c.city ?? undefined,
        meta: [`${c.approvedLanes} lanes`, c.rateCard ? `Rate card ${c.rateCard.rates} rates` : 'No rate card'].join(
          ' · ',
        ),
        badge: statusWord(c),
        intent: { kind: 'carrier', id: c.id },
      })),
      search: { placeholder: 'Carrier name or city', target: 'carrier' },
      nav: [carrierBack, MENU_NAV],
    },
  };
}

async function carrierDetail(id: string): Promise<GuideReply> {
  const { carrier: c } = await api<{ carrier: Carrier }>(`/carriers/${encodeURIComponent(id)}`);
  const lines: { label: string; value: string }[] = [];
  const add = (label: string, value: string | null | undefined) => value && lines.push({ label, value });
  add('City', c.city);
  add('Contact', [c.contactName, c.contactPhone ?? c.phone].filter(Boolean).join(' · '));
  add('Approved lanes', String(c.approvedLanes));
  add(
    'Rate card',
    c.rateCard
      ? `${c.rateCard.rates} rates${c.rateCard.validTo ? `, valid to ${dateShort(c.rateCard.validTo)}` : ''}`
      : 'None yet',
  );
  add('Priority', c.priority ? c.priority[0] + c.priority.slice(1).toLowerCase() : null);
  return {
    content: `Here are the details for ${c.name}.`,
    guide: {
      detail: { title: c.name, badge: statusWord(c), lines },
      options: [{ label: 'Book a shipment', intent: { kind: 'book' } }],
      links: [{ label: 'Open in Master data', href: '/masters?tab=carriers' }],
      nav: [back('Browse carriers', { kind: 'carrierList' }), MENU_NAV],
    },
  };
}

const laneTitle = (l: Lane) => `${l.origin} → ${l.destination}`;
const laneTruck = (l: Lane) => (l.truckType === ANY_TRUCK ? 'any truck type' : l.truckType);

async function lanes(): Promise<GuideReply> {
  const { lanes: all } = await api<{ lanes: Lane[] }>('/lanes');
  const active = all.filter((l) => l.isActive);
  if (!active.length)
    return {
      content: 'You have no active routes yet. A route links a pickup, a drop and a truck type to your carriers.',
      guide: {
        options: [{ label: 'Browse carriers', intent: { kind: 'carrierList' } }],
        links: [{ label: 'Open lanes in Master data', href: '/masters?tab=lanes' }],
        nav: [carrierBack, MENU_NAV],
      },
    };
  return {
    content: 'Which route would you like to look at?',
    guide: {
      records: active.slice(0, 12).map((l) => ({
        id: l.id,
        title: laneTitle(l),
        subtitle: laneTruck(l),
        meta: `${l.carriers.length} carrier${l.carriers.length === 1 ? '' : 's'}`,
        intent: { kind: 'lane', id: l.id },
      })),
      nav: [carrierBack, MENU_NAV],
    },
  };
}

async function lane(id: string): Promise<GuideReply> {
  // The carrier list says whether one that hasn't joined is still waiting for approval (lanes only have a status).
  const [{ lanes: all }, { carriers: mine }] = await Promise.all([
    api<{ lanes: Lane[] }>('/lanes'),
    api<{ carriers: Carrier[] }>('/carriers'),
  ]);
  const l = all.find((x) => x.id === id);
  if (!l)
    return { content: 'That route is not there any more. Would you like to see the others?', guide: { options: [{ label: 'See routes', intent: { kind: 'lanes' } }], nav: [MENU_NAV] } };
  return {
    content: l.carriers.length
      ? `${laneTitle(l)} (${laneTruck(l)}) has ${l.carriers.length} carrier${l.carriers.length === 1 ? '' : 's'}. Tap one for details.`
      : `${laneTitle(l)} (${laneTruck(l)}) has no carriers yet. You could book it and ask carriers to quote.`,
    guide: {
      records: l.carriers.map((c) => ({
        id: c.id,
        title: c.name,
        badge: statusWord(mine.find((x) => x.id === c.id) ?? c),
        intent: { kind: 'carrier', id: c.id },
      })),
      options: [{ label: 'Book a shipment', intent: { kind: 'book' } }],
      links: [{ label: 'Open Master data › Lanes', href: '/masters?tab=lanes' }],
      nav: [back('Routes', { kind: 'lanes' }), MENU_NAV],
    },
  };
}

/** The API's answer for a route it does not have (an API that is older than this screen). */
export const missingRoute = (e: unknown) =>
  e instanceof ApiError && ((e.status === 404 && e.body.message === 'No such API route.') || e.status === 405);

/** When the quick booking cannot be used: book with the AI (its own request for details) or on the page. */
export const BOOK_FALLBACK: GuideReply = {
  content: "Quick booking isn't available on this server yet. I can still book with you in a chat, or you can use the Book a shipment page.",
  guide: {
    options: [{ label: 'Book with the assistant', intent: { kind: 'ask', text: 'Book a shipment' } }],
    links: [{ label: 'Use the booking page', href: '/shipments/new', primary: true }],
    nav: [MENU_NAV],
  },
};

/** Runs one guided step. Throws on API failure (the caller shows Retry). */
export async function runGuideIntent(intent: GuideIntent, env?: GuideEnv): Promise<GuideReply> {
  // The carrier workspace has its own steps over the carrier APIs; the chat around them is the same.
  if (env?.carrier && intent.kind !== 'other' && intent.kind !== 'ask') return runCarrierIntent(intent, env.user);
  switch (intent.kind) {
    case 'menu':
      return { content: 'What would you like to do next?', guide: { options: GUIDE_MENU } };
    case 'book':
      throw new Error('book is started by the conversation, not run as a guided step');
    case 'track':
      return track();
    case 'search':
      return search(intent.q);
    case 'shipment':
      return shipmentDetail(intent.id);
    case 'docs':
      return shipperDocsStep(intent);
    case 'shipments':
      return shipmentsMenu();
    case 'shipmentList': {
      const parent =
        intent.from === 'exceptions'
          ? back('View exceptions', { kind: 'exceptions' })
          : intent.from === 'bookings'
            ? back('Manage bookings', { kind: 'bookings' })
            : back('View shipments', { kind: 'shipments' });
      return shipmentList(intent, parent);
    }
    case 'exceptions':
      return exceptionsMenu();
    case 'bookings':
      return bookingsMenu();
    case 'carriers':
      return carriersMenu();
    case 'carrierList':
      return carrierList(intent.q);
    case 'carrier':
      return carrierDetail(intent.id);
    case 'lanes':
      return lanes();
    case 'lane':
      return lane(intent.id);
    case 'other':
      return {
        content: 'Of course. Type your question below, or pick one of these. I can look things up and get changes ready for you to confirm.',
        guide: {
          options: (env?.carrier ? CARRIER_ASSISTANT_STARTERS : ASSISTANT_STARTERS.filter((s) => !/^book/i.test(s))).map((s) => ({
            label: s,
            intent: { kind: 'ask', text: s },
          })),
          nav: [MENU_NAV],
        },
      };
    case 'ask':
      throw new Error('ask is sent to the AI, not run as a guided step');
    default:
      throw new Error(`${intent.kind} is not a guided step`);
  }
}

/** A card's state as the user sees it: PENDING past its expiry counts as expired. */
export const effectiveStatus = (a: AssistantAction): ActionStatus =>
  a.status === 'PENDING' && Date.parse(a.expiresAt) <= Date.now() ? 'EXPIRED' : a.status;

/**
 * What to offer under a confirm card, by its state. Waiting: change the details (guided bookings). Confirmed: the
 * next job, never "Edit details" (the booking exists). Cancelled or expired: edit the details, or start again.
 */
export function actionNext(
  action: AssistantAction,
  opts: { carrier: boolean; change?: GuideIntent },
): GuideBlock | null {
  const status = effectiveStatus(action);
  const booking = action.kind === 'CREATE_BOOKING';
  const change: GuideOption | null = opts.change ? { label: 'Edit details', intent: opts.change } : null;
  // Waiting: Edit details is inside the card itself (between Confirm and Cancel), so nothing is repeated here.
  if (status === 'PENDING') return change ? { nav: [MENU_NAV] } : null;
  if (status === 'CONFIRMED')
    return {
      options: opts.carrier
        ? [
            ...(action.tripNumber ? [{ label: `← ${action.tripNumber}`, intent: { kind: 'cSearch', q: action.tripNumber } } as GuideOption] : []),
            { label: 'View shipments', intent: { kind: 'cShipments' } },
          ]
        : [
            ...(booking ? [{ label: 'Book another shipment', intent: { kind: 'book' } } as GuideOption] : []),
            { label: 'Track a shipment', intent: { kind: 'track' } },
          ],
      nav: [MENU_NAV],
    };
  // Cancelled or expired.
  if (opts.carrier) return { nav: [MENU_NAV] };
  if (booking)
    return {
      options: [change ?? { label: 'Book a shipment', intent: { kind: 'book' } }],
      nav: [MENU_NAV],
    };
  return { nav: [MENU_NAV] };
}
