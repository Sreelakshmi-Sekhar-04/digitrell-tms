import { ApiError, api } from '@/lib/api';
import { dateShort, dateTimeIST, istDate, nowIstLocal } from '@/utils/date.utils';
import { rupees, tonnes } from '@/utils/format.utils';
import { TRIP_TABS } from '@/constants/trip.constants';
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
      content: `No shipments in ${intent.label.toLowerCase()} right now.`,
      guide: { nav: [parent, MENU_NAV], options: [{ label: 'Book a shipment', intent: { kind: 'book' } }] },
    };
  const shown = res.trips.slice(0, GUIDE_LIST_LIMIT);
  return {
    content: `${intent.label === 'All' ? 'All shipments' : intent.label}: ${listText(res.total, shown.length, 'shipments').toLowerCase()} Pick one to see its status.`,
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
  return {
    content: `Here is the latest on ${trip.number}.`,
    guide: {
      detail: { title: trip.number, status: trip.status, lines },
      links: [{ label: 'Open shipment details', href: `/shipments/${encodeURIComponent(trip.id)}`, primary: true }],
      nav: [trackBack, MENU_NAV],
    },
  };
}

async function search(q: string): Promise<GuideReply> {
  const res = await api<TripListRes>(tripsPath({ tab: 'all', q }));
  if (!res.trips.length)
    return {
      content: `No shipment matches “${q}”. Try a shipment number such as SH-1042, a reference or a city.`,
      guide: {
        search: { placeholder: 'Shipment number, reference or city', target: 'shipment' },
        options: [{ label: 'Ask the assistant instead', intent: { kind: 'ask', text: q } }],
        nav: [trackBack, MENU_NAV],
      },
    };
  // One exact number match: go straight to its status.
  const exact = res.trips.find((t) => t.number.toLowerCase() === q.trim().toLowerCase());
  if (exact) return shipmentDetail(exact.id);
  const shown = res.trips.slice(0, GUIDE_LIST_LIMIT);
  return {
    content: `${listText(res.total, shown.length, `shipments matching “${q}”`)} Pick one.`,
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
      ? `${listText(res.total, shown.length, 'shipments on the road')} Pick one, or type a shipment number below.`
      : 'No shipments are on the road right now. Type a shipment number to look one up, or view all shipments.',
    guide: {
      records: shown.map(tripRecord),
      search: { placeholder: 'Shipment number, reference or city', target: 'shipment' },
      ...(shown.length ? {} : { options: [{ label: 'View shipments', intent: { kind: 'shipments' } }] }),
      nav: [MENU_NAV],
    },
  };
}

async function shipmentsMenu(): Promise<GuideReply> {
  const res = await api<TripListRes>(tripsPath({ tab: 'all' }));
  return {
    content: 'Which shipments would you like to see?',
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
    content: 'Which exceptions would you like to see?',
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
    content:
      'Your bookings: pick a group to see them. Award, extend, send again and cancel are on each shipment’s page.',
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
    content: 'How would you like to find a carrier?',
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

async function carrierList(q?: string): Promise<GuideReply> {
  const { carriers } = await api<{ carriers: Carrier[] }>('/carriers');
  const needle = (q ?? '').trim().toLowerCase();
  const found = needle
    ? carriers.filter((c) => `${c.name} ${c.city ?? ''}`.toLowerCase().includes(needle))
    : carriers.filter((c) => c.isActive);
  if (!found.length)
    return {
      content: needle ? `No carrier matches “${q}”.` : 'You have no active carriers yet.',
      guide: {
        search: { placeholder: 'Carrier name or city', target: 'carrier' },
        links: [{ label: 'Open Master data › Carriers', href: '/masters?tab=carriers' }],
        nav: [carrierBack, MENU_NAV],
      },
    };
  const shown = found.slice(0, GUIDE_LIST_LIMIT);
  return {
    content: `${listText(found.length, shown.length, needle ? `carriers matching “${q}”` : 'active carriers')} Pick one, or search by name.`,
    guide: {
      records: shown.map((c) => ({
        id: c.id,
        title: c.name,
        subtitle: c.city ?? undefined,
        meta: [`${c.approvedLanes} lanes`, c.rateCard ? `Rate card ${c.rateCard.rates} rates` : 'No rate card'].join(
          ' · ',
        ),
        badge: STATUS_WORD[c.status] ?? c.status,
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
    content: `Here are ${c.name}’s details.`,
    guide: {
      detail: { title: c.name, badge: STATUS_WORD[c.status] ?? c.status, lines },
      options: [{ label: 'Book a shipment', intent: { kind: 'book' } }],
      links: [{ label: 'Open Master data › Carriers', href: '/masters?tab=carriers', primary: true }],
      nav: [back('Browse carriers', { kind: 'carrierList' }), MENU_NAV],
    },
  };
}

const laneTitle = (l: Lane) => `${l.origin} → ${l.destination}`;

async function lanes(): Promise<GuideReply> {
  const { lanes: all } = await api<{ lanes: Lane[] }>('/lanes');
  const active = all.filter((l) => l.isActive);
  if (!active.length)
    return {
      content: 'You have no active lanes yet. Lanes link a route and truck type to your carriers.',
      guide: {
        links: [{ label: 'Open Master data › Lanes', href: '/masters?tab=lanes' }],
        nav: [carrierBack, MENU_NAV],
      },
    };
  return {
    content: 'Pick a route to see its carriers.',
    guide: {
      records: active.slice(0, 12).map((l) => ({
        id: l.id,
        title: laneTitle(l),
        subtitle: l.truckType,
        meta: `${l.carriers.length} carrier${l.carriers.length === 1 ? '' : 's'}`,
        intent: { kind: 'lane', id: l.id },
      })),
      nav: [carrierBack, MENU_NAV],
    },
  };
}

async function lane(id: string): Promise<GuideReply> {
  const { lanes: all } = await api<{ lanes: Lane[] }>('/lanes');
  const l = all.find((x) => x.id === id);
  if (!l)
    return { content: 'That lane is no longer there.', guide: { nav: [back('Routes', { kind: 'lanes' }), MENU_NAV] } };
  return {
    content: l.carriers.length
      ? `${laneTitle(l)} (${l.truckType}) has ${l.carriers.length} carrier${l.carriers.length === 1 ? '' : 's'}. Pick one for details.`
      : `${laneTitle(l)} (${l.truckType}) has no carriers yet.`,
    guide: {
      records: l.carriers.map((c) => ({
        id: c.id,
        title: c.name,
        badge: STATUS_WORD[c.status] ?? c.status,
        intent: { kind: 'carrier', id: c.id },
      })),
      options: [{ label: 'Book a shipment', intent: { kind: 'book' } }],
      links: [{ label: 'Open Master data › Lanes', href: '/masters?tab=lanes' }],
      nav: [back('Routes', { kind: 'lanes' }), MENU_NAV],
    },
  };
}

interface BookingFormRes {
  form: AssistantForm;
  recent: { label: string; values: Record<string, string | number> }[];
}

/** The API's answer for a route it does not have (an API that is older than this screen). */
export const missingRoute = (e: unknown) =>
  e instanceof ApiError && ((e.status === 404 && e.body.message === 'No such API route.') || e.status === 405);

/** When the quick booking form cannot be used: book with the AI (its own booking form) or on the page. */
export const BOOK_FALLBACK: GuideReply = {
  content:
    'The quick booking form is not available on this server yet. You can still book with the assistant, which asks for the same details, or on the Book a shipment page.',
  guide: {
    options: [{ label: 'Book with the assistant', intent: { kind: 'ask', text: 'Book a shipment' } }],
    links: [{ label: 'Open the Book a shipment page', href: '/shipments/new', primary: true }],
    nav: [MENU_NAV],
  },
};

const norm = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * A prefilled value counts only if the server would accept it: a choice must match one of today's options (ignoring
 * case, and the option's own spelling is used), a date must not be past. A material may be new text. Anything else
 * is left blank so the form asks. Returns the values to keep and the labels that were dropped.
 */
export function cleanPrefill(
  fields: AssistantForm['fields'],
  prefill: Record<string, string | number>,
): { kept: Record<string, string | number>; dropped: string[] } {
  const kept: Record<string, string | number> = {};
  const dropped: string[] = [];
  for (const f of fields) {
    const raw = prefill[f.key];
    if (raw === undefined || raw === '') continue;
    if (f.kind === 'choice' && f.options?.length) {
      const hit = f.options.find((o) => norm(o) === norm(raw));
      if (hit) kept[f.key] = hit;
      else if (f.key === 'material') kept[f.key] = String(raw);
      else dropped.push(f.label);
    } else if (f.kind === 'date' && !(String(raw) >= istDate(0) && String(raw) <= istDate(60))) {
      dropped.push(f.label);
    } else if (f.kind === 'datetime' && String(raw) < nowIstLocal()) {
      dropped.push(f.label);
    } else kept[f.key] = raw;
  }
  return { kept, dropped };
}

async function book(intent: Extract<GuideIntent, { kind: 'book' }>): Promise<GuideReply> {
  let res: BookingFormRes;
  try {
    res = await api<BookingFormRes>('/assistant/guide/booking-form');
  } catch (e) {
    if (missingRoute(e)) {
      console.warn('assistant: /assistant/guide/booking-form is missing on the API; restart or redeploy the backend.');
      return BOOK_FALLBACK;
    }
    throw e;
  }
  const { form, recent } = res;
  const pickup = form.fields.find((f) => f.key === 'pickup');
  if (!pickup?.options?.length)
    return {
      content: 'Shipments pick the pickup and drop from your saved addresses, so save your addresses first.',
      guide: { links: [{ label: 'Add addresses', href: '/masters?tab=addresses', primary: true }], nav: [MENU_NAV] },
    };
  const { kept, dropped } = cleanPrefill(form.fields, intent.prefill ?? {});
  // Fields with a server default are selected in their own step, but are not "already answered" until touched.
  const fields = form.fields.map((f) =>
    kept[f.key] !== undefined
      ? { ...f, value: kept[f.key] }
      : f.value !== undefined && f.value !== ''
        ? { ...f, isDefault: true }
        : f,
  );
  const askAgain = dropped.length ? ` ${dropped.join(', ')} could not be kept (no longer available), so choose it again.` : '';
  const content = intent.prefill
    ? intent.label
      ? `${dropped.length ? 'I filled in what I could from that shipment.' : 'I filled in the route, truck and material from that shipment.'}${askAgain} Choose the rest: related details are grouped together.`
      : `Your answers are kept.${askAgain} Change what you need, then show the summary again.`
    : 'Let’s book a shipment. Pick the details below; related ones are grouped together, and nothing is booked until you confirm.';
  return {
    content,
    form: { ...form, fields, guided: 'booking' },
    guide: {
      ...(recent.length && !intent.prefill
        ? {
            recent: {
              label: 'Repeat a recent shipment',
              options: recent.slice(0, 3).map((r) => ({
                label: `Repeat: ${r.label}`,
                intent: { kind: 'book', prefill: r.values, label: r.label },
              })),
            },
          }
        : {}),
      links: [{ label: 'Open the Book a shipment page', href: '/shipments/new' }],
      nav: [MENU_NAV],
    },
  };
}

/** Runs one guided step. Throws on API failure (the caller shows Retry). */
export async function runGuideIntent(intent: GuideIntent, env?: GuideEnv): Promise<GuideReply> {
  // The carrier workspace has its own steps over the carrier APIs; the chat around them is the same.
  if (env?.carrier && intent.kind !== 'other' && intent.kind !== 'ask') return runCarrierIntent(intent, env.user);
  switch (intent.kind) {
    case 'menu':
      return { content: 'What would you like to do next?', guide: { options: GUIDE_MENU } };
    case 'book':
      return book(intent);
    case 'track':
      return track();
    case 'search':
      return search(intent.q);
    case 'shipment':
      return shipmentDetail(intent.id);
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
        content:
          'Sure. Type your question below, or pick one of these. I can look things up and prepare changes for you to confirm.',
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
      throw new Error(`${intent.kind} is a carrier step`);
  }
}

/** A card's state as the user sees it: PENDING past its expiry counts as expired. */
export const effectiveStatus = (a: AssistantAction): ActionStatus =>
  a.status === 'PENDING' && Date.parse(a.expiresAt) <= Date.now() ? 'EXPIRED' : a.status;

/**
 * What to offer under a confirm card, by its state. Waiting: change the details (guided bookings). Confirmed: the
 * next job, never "Change details" (the booking exists). Cancelled or expired: change the details, or start again.
 */
export function actionNext(
  action: AssistantAction,
  opts: { carrier: boolean; change?: GuideIntent },
): GuideBlock | null {
  const status = effectiveStatus(action);
  const booking = action.kind === 'CREATE_BOOKING';
  const change: GuideOption | null = opts.change ? { label: 'Change details', intent: opts.change } : null;
  if (status === 'PENDING') return change ? { nav: [change, MENU_NAV] } : null;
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
