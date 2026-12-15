import { api } from '@/lib/api';
import { dateShort, dateTimeIST } from '@/utils/date.utils';
import { rupees, tonnes } from '@/utils/format.utils';
import { hasRole } from '@/utils/carrier.utils';
import { CARRIER_CAN, CARRIER_GUIDE_MENU, GUIDE_LIST_LIMIT } from '@/constants/assistant.constants';
import {
  CLAIM_STATUS_LABELS,
  DRIVER_STATUS_UI,
  LOADS_TABS,
  PROBLEM_KIND_OPTIONS,
  TRUCK_STATUS_UI,
} from '@/constants/carrier.constants';
import type {
  AssistantForm,
  AssistantFormField,
  CarrierFormKind,
  CarrierLoadView,
  GuideAction,
  GuideIntent,
  GuideOption,
  GuideRecord,
} from '@/types/assistant.types';
import type {
  CarrierApproval,
  CarrierHomeRes,
  Driver,
  LoadDetail,
  LoadPanel,
  LoadSummary,
  LoadsTabId,
  Truck,
  TripMoney,
} from '@/types/carrier.types';
import type { SessionUser } from '@/types/auth.types';

/**
 * The carrier side of the guided chat. Every step reads the carrier APIs the carrier pages already use (same
 * company scoping and role checks on the server); every change is prepared by the carrier action the AI uses
 * (POST /assistant/guide/action) and only happens when the user presses Confirm on its card.
 */
export interface CarrierGuideReply {
  content: string;
  guide?: import('@/types/assistant.types').GuideBlock;
  form?: AssistantForm;
}

type Who = SessionUser | null;
const can = (user: Who, roles: readonly string[]) => hasRole(user, ...roles);

export const CARRIER_MENU_NAV: GuideOption = { label: 'Main menu', intent: { kind: 'menu' } };
const back = (label: string, intent: GuideIntent): GuideOption => ({ label: `← ${label}`, intent });

/** The menu options this user's roles allow (the API enforces the same roles on every call). */
export const carrierMenu = (user: Who): GuideOption[] =>
  CARRIER_GUIDE_MENU.filter((o) => !o.roles || can(user, o.roles)).map(({ label, intent }) => ({ label, intent }));

/** Which loads a view lists: a Shipments tab (API group), optionally narrowed to some stages (panels). */
const VIEWS: Record<CarrierLoadView, { group: LoadsTabId; panels?: LoadPanel[]; empty: string }> = {
  all: { group: 'all', empty: 'You have no shipments yet.' },
  action: { group: 'action', empty: 'Nothing needs you right now.' },
  transit: { group: 'transit', empty: 'No shipments are on the road right now.' },
  delivered: { group: 'delivered', empty: 'No delivered shipments yet.' },
  closed: { group: 'closed', empty: 'No closed shipments yet.' },
  offers: { group: 'all', panels: ['offer'], empty: 'No quote requests are waiting for your answer.' },
  assign: { group: 'all', panels: ['won', 'assigned'], empty: 'No won shipments are waiting for a truck.' },
  status: { group: 'all', panels: ['ready', 'transit'], empty: 'No shipments are ready for pickup or on the road.' },
  report: { group: 'all', panels: ['transit'], empty: 'No shipments are on the road, so there is nothing to report on.' },
  hold: { group: 'all', panels: ['hold'], empty: 'No shipments are on hold: there are no open problems.' },
  pod: { group: 'all', panels: ['delivered'], empty: 'No delivered shipments are waiting for the POD.' },
  unbilled: { group: 'all', panels: ['unbilled'], empty: 'No shipments are waiting to be invoiced.' },
  invoiced: { group: 'all', panels: ['invoiced'], empty: 'No invoices are waiting for payment.' },
};

const route = (l: { origin: string | null; destination: string | null }) =>
  [l.origin, l.destination].filter(Boolean).join(' → ');

const loadRecord = (l: LoadSummary): GuideRecord => ({
  id: l.id,
  title: l.number,
  subtitle: route(l) || undefined,
  meta: [l.shipper, l.pickupDate ? `Pickup ${dateShort(l.pickupDate)}` : '', l.truckType, l.nextStep]
    .filter(Boolean)
    .join(' · '),
  badge: l.label,
  tone: l.tone,
  intent: { kind: 'cLoad', id: l.id },
});

function listText(total: number, shown: number, noun: string) {
  return total > shown
    ? `Here are ${shown} of ${total} ${noun}.`
    : `Here ${total === 1 ? 'is' : 'are'} ${total} ${noun}.`;
}

const pagePath = (view: CarrierLoadView) => {
  const tab = VIEWS[view].group;
  return tab === 'all' ? '/carrier/shipments' : `/carrier/shipments?tab=${tab}`;
};

const fetchLoads = (group: LoadsTabId, q = '') =>
  api<{ loads: LoadSummary[]; counts: Record<LoadsTabId, number> }>(
    `/carrier/loads?group=${group}&q=${encodeURIComponent(q)}`,
  );

const FILTER_LABEL = { origin: 'From', destination: 'To', truckType: 'Truck' } as const;

/** Filter chips from the values in the list itself (pickup city, drop city, truck type), only when they help. */
function filterOptions(loads: LoadSummary[], intent: Extract<GuideIntent, { kind: 'cLoads' }>): GuideOption[] {
  if (intent.filter || loads.length < 3) return [];
  const out: GuideOption[] = [];
  for (const field of ['origin', 'destination', 'truckType'] as const) {
    const values = [...new Set(loads.map((l) => l[field]).filter((v): v is string => !!v))];
    if (values.length < 2) continue;
    for (const value of values.slice(0, 4))
      out.push({
        label: `${FILTER_LABEL[field]}: ${value}`,
        hint: String(loads.filter((l) => l[field] === value).length),
        intent: { ...intent, filter: { field, value } },
      });
  }
  return out.slice(0, 8);
}

async function loadList(intent: Extract<GuideIntent, { kind: 'cLoads' }>, user: Who): Promise<CarrierGuideReply> {
  const v = VIEWS[intent.view];
  const res = await fetchLoads(v.group);
  let loads = v.panels ? res.loads.filter((l) => v.panels!.includes(l.panel)) : res.loads;
  const all = loads;
  if (intent.filter) loads = loads.filter((l) => l[intent.filter!.field] === intent.filter!.value);
  const isTab = !v.panels;
  const parent = isTab ? back('View shipments', { kind: 'cShipments' }) : null;
  const nav = [...(parent ? [parent] : []), CARRIER_MENU_NAV];
  const extra: GuideOption[] = [];
  if (intent.view === 'hold' && can(user, CARRIER_CAN.run))
    extra.push({ label: 'Report a new problem', intent: { kind: 'cLoads', view: 'report', label: 'On the road' } });
  if (!loads.length)
    return {
      content: v.empty,
      guide: {
        options: [...extra, { label: 'View shipments', intent: { kind: 'cShipments' } }],
        links: [{ label: 'Open Shipments', href: pagePath(intent.view) }],
        nav,
      },
    };
  const shown = loads.slice(0, GUIDE_LIST_LIMIT);
  const filterNote = intent.filter ? ` (${FILTER_LABEL[intent.filter.field].toLowerCase()} ${intent.filter.value})` : '';
  return {
    content: `${intent.label}${filterNote}: ${listText(loads.length, shown.length, 'shipments').toLowerCase()} Pick one to see its details and what you can do next.`,
    guide: {
      records: shown.map(loadRecord),
      options: [
        ...extra,
        ...filterOptions(all, intent),
        ...(intent.filter ? [{ label: 'Clear filter', intent: { ...intent, filter: undefined } }] : []),
      ],
      search: { placeholder: 'Shipment number, shipper or city', target: 'load' },
      links: [{ label: `Open ${isTab ? intent.label : 'Shipments'}`, href: pagePath(intent.view) }],
      nav,
    },
  };
}

async function shipmentsMenu(): Promise<CarrierGuideReply> {
  const res = await fetchLoads('all');
  return {
    content: 'Which shipments would you like to see?',
    guide: {
      options: LOADS_TABS.map((t) => ({
        label: t.label,
        hint: String(res.counts[t.id] ?? 0),
        intent: { kind: 'cLoads', view: t.id, label: t.label },
      })),
      search: { placeholder: 'Shipment number, shipper or city', target: 'load' },
      nav: [CARRIER_MENU_NAV],
    },
  };
}

async function search(q: string, user: Who): Promise<CarrierGuideReply> {
  const res = await fetchLoads('all', q);
  const exact = res.loads.find((l) => l.number.toLowerCase() === q.trim().toLowerCase());
  if (exact) return loadDetail(exact.id, user);
  if (!res.loads.length)
    return {
      content: `No shipment matches “${q}”. Try a shipment number such as SH-1042, a shipper or a city.`,
      guide: {
        search: { placeholder: 'Shipment number, shipper or city', target: 'load' },
        options: [{ label: 'Ask the assistant instead', intent: { kind: 'ask', text: q } }],
        nav: [CARRIER_MENU_NAV],
      },
    };
  const shown = res.loads.slice(0, GUIDE_LIST_LIMIT);
  return {
    content: `${listText(res.loads.length, shown.length, `shipments match “${q}”`)} Pick one.`,
    guide: {
      records: shown.map(loadRecord),
      links: [{ label: 'See all matches in Shipments', href: `/carrier/shipments?q=${encodeURIComponent(q)}` }],
      nav: [CARRIER_MENU_NAV],
    },
  };
}

const getLoad = (id: string) => api<{ load: LoadDetail }>(`/carrier/loads/${encodeURIComponent(id)}`).then((r) => r.load);

const prep = (label: string, kind: string, args: GuideAction['args']): GuideOption => ({
  label,
  intent: { kind: 'cPrepare', label, action: { kind, args } },
});
const form = (label: string, l: LoadDetail, f: CarrierFormKind, claim?: string): GuideOption => ({
  label,
  intent: { kind: 'cForm', id: l.id, form: f, ...(claim ? { claim } : {}) },
});

/**
 * What the user can do next on this shipment: only the steps its current stage allows (the same rules as the
 * load page's panels), and only those the user's roles allow. The server checks both again before the card.
 */
export function loadOptions(l: LoadDetail, user: Who): GuideOption[] {
  const x = l.execution;
  const out: GuideOption[] = [];
  const n = l.number;
  switch (l.panel) {
    case 'offer':
      if (!can(user, CARRIER_CAN.answer)) break;
      if (l.offer?.action !== 'QUOTE')
        out.push(prep(`Accept${l.amount != null ? ` at ${rupees(l.amount)}` : ''}`, 'ACCEPT_OFFER', { number: n }));
      out.push(form('Pass', l, 'decline'));
      break;
    case 'won':
    case 'assigned':
      if (can(user, CARRIER_CAN.assign))
        out.push({
          label: l.panel === 'won' ? 'Assign truck and driver' : 'Change truck or driver',
          intent: { kind: 'cAssign', id: l.id },
        });
      break;
    case 'ready':
      if (!can(user, CARRIER_CAN.run) || !x) break;
      if (!x.tracking.reachedPickup) out.push(prep('Reached pickup', 'ADD_TRIP_EVENT', { number: n, step: 'REACHED_PICKUP' }));
      else out.push(form('Loaded: start trip', l, 'loaded'));
      break;
    case 'transit':
      if (!can(user, CARRIER_CAN.run) || !x) break;
      if (!x.tracking.reachedDrop) {
        out.push(form('Update location', l, 'location'));
        out.push(prep('Reached drop', 'ADD_TRIP_EVENT', { number: n, step: 'REACHED_DROP' }));
      } else out.push(form('Mark delivered', l, 'delivered'));
      out.push(form('Report a problem', l, 'problem'));
      break;
    case 'delivered':
      if (can(user, CARRIER_CAN.run) && x?.pod && !x.pod.uploaded) out.push(form('Submit POD', l, 'pod'));
      break;
    case 'unbilled':
      if (can(user, CARRIER_CAN.bill) && !x?.billing?.approval) out.push(form('Send invoice', l, 'invoice'));
      break;
    case 'invoiced':
      if (!can(user, CARRIER_CAN.bill)) break;
      if (x?.invoice?.status === 'QUERIED') out.push(form('Send the corrected invoice', l, 'invoice'));
      else if (x?.invoice?.overdue) out.push(prep('Send payment reminder', 'SEND_INVOICE_REMINDER', { number: n }));
      break;
  }
  // Claims the shipper raised wait for an answer at any stage after delivery.
  if (x && can(user, CARRIER_CAN.run))
    for (const c of x.claims.filter((c) => c.status === 'RAISED')) {
      out.push(prep(`Accept claim ${c.number}`, 'RESPOND_CLAIM', { claim: c.number, accept: true }));
      out.push(form(`Dispute claim ${c.number}`, l, 'dispute', c.number));
    }
  if (x?.driverName && ['ready', 'transit', 'hold', 'delivered', 'unbilled', 'invoiced'].includes(l.panel))
    out.push({ label: 'Driver advances', intent: { kind: 'cAdvances', id: l.id } });
  return out;
}

async function loadDetail(id: string, user: Who): Promise<CarrierGuideReply> {
  const l = await getLoad(id);
  const x = l.execution;
  const lines: { label: string; value: string }[] = [];
  const add = (label: string, value: string | null | undefined) => value && lines.push({ label, value });
  add('Shipper', l.shipper);
  add(
    'Route',
    [
      l.pickup ? `${l.pickup.name}, ${l.pickup.city}` : l.origin,
      l.drop ? `${l.drop.name}, ${l.drop.city}` : l.destination,
    ]
      .filter(Boolean)
      .join(' → '),
  );
  add('Pickup date', l.pickupDate ? dateShort(l.pickupDate) : null);
  add('Reporting time', l.reportingAt ? dateTimeIST(l.reportingAt) : null);
  add('Truck type', [l.truckType, l.bodyType].filter(Boolean).join(' · '));
  add('Material', [l.material, l.weightTonnes != null ? tonnes(l.weightTonnes) : ''].filter(Boolean).join(' · '));
  add(l.panel === 'offer' ? 'Contract rate' : l.panel === 'quoted' ? 'Your quote' : 'Freight', l.amount != null ? rupees(l.amount) : null);
  add('Answer by', l.panel === 'offer' && l.respondBy ? dateTimeIST(l.respondBy) : null);
  if (x) {
    add('Truck', [x.truckNumber, x.driverName].filter(Boolean).join(' · '));
    add('LR', x.lr?.number);
    add('ETA at drop', x.eta ? dateTimeIST(x.eta) : null);
    add('Last location', x.lastLocation ? `${x.lastLocation}${x.lastUpdateAt ? ` (${dateTimeIST(x.lastUpdateAt)})` : ''}` : null);
    if (x.tracking.events.length) add('Milestones', x.tracking.events.map((e) => e.label).join(' → '));
    if (x.exception)
      add(
        'Problem',
        `${x.exception.kind[0]}${x.exception.kind.slice(1).toLowerCase()}: ${x.exception.description} (${x.exception.status.replace(/_/g, ' ').toLowerCase()})`,
      );
    if (x.exception?.proposal?.label) add('Fix', x.exception.proposal.label);
    if (x.deliveredAt) add('Delivered', `${dateTimeIST(x.deliveredAt)} · ${x.goodQty ?? 0} good, ${x.damagedQty ?? 0} damaged or short`);
    if (x.pod) add('POD', x.pod.accepted ? 'Accepted' : x.pod.uploaded ? 'Uploaded, waiting for the shipper' : 'Not uploaded yet');
    for (const c of x.claims) add(`Claim ${c.number}`, `${rupees(c.amount)} · ${CLAIM_STATUS_LABELS[c.status] ?? c.status}`);
    // Invoice amounts only for the roles that bill (owner, accounts).
    if (can(user, CARRIER_CAN.bill)) {
      if (x.invoice)
        add(
          'Invoice',
          `${x.invoice.number} · ${rupees(x.invoice.total)} · ${x.invoice.paidAt ? `paid ${dateShort(x.invoice.paidAt)}` : `${x.invoice.status.toLowerCase()}, due ${dateShort(x.invoice.dueDate)}${x.invoice.overdue ? ' (overdue)' : ''}`}`,
        );
      else if (x.billing) add('To invoice', `${rupees(x.billing.total)}${x.billing.blocked ? ` · ${x.billing.blocked.message}` : ''}`);
      if (x.invoice?.queryReason) add('Shipper’s query', x.invoice.queryReason);
    }
  }
  add('Next step', l.nextStep);
  const options = loadOptions(l, user);
  // A broadcast without a contract rate: the carrier types its own rate on the shipment page (its quote form).
  const price = l.offer?.action === 'QUOTE' && can(user, CARRIER_CAN.answer);
  return {
    content: price
      ? l.panel === 'quoted'
        ? `Your quote for ${l.number} is with the shipper. You can still change it on the shipment page.`
        : `${l.number} needs your own rate. Press Send your rate to enter it, or pass.`
      : options.length
      ? `Here is ${l.number}. What would you like to do?`
      : `Here is ${l.number}. There is nothing for you to do on it in the chat right now.`,
    guide: {
      detail: { title: l.number, badge: l.label, tone: l.tone, lines },
      options,
      links: [
        {
          label: price ? (l.panel === 'quoted' ? 'Change your rate' : 'Send your rate') : 'Open shipment details',
          href: `/carrier/shipments/${encodeURIComponent(l.id)}`,
          primary: true,
        },
      ],
      nav: [back('View shipments', { kind: 'cShipments' }), CARRIER_MENU_NAV],
    },
  };
}

/** Assign: pick a truck from the load's own list (type match, papers, free), then a free driver; then the card. */
async function assign(intent: Extract<GuideIntent, { kind: 'cAssign' }>): Promise<CarrierGuideReply> {
  const l = await getLoad(intent.id);
  const a = l.execution?.assignment;
  const nav = [back(l.number, { kind: 'cLoad', id: l.id }), CARRIER_MENU_NAV];
  const page = { label: 'Open shipment details', href: `/carrier/shipments/${encodeURIComponent(l.id)}` };
  if (!a)
    return {
      content: `${l.number} is not waiting for a truck (${l.label}).`,
      guide: { links: [page], nav },
    };
  if (!intent.truck) {
    const usable = a.trucks.filter((t) => t.matchesType && (t.status === 'READY' || t.status === 'EXPIRING'));
    return {
      content: usable.length
        ? `Which truck should run ${l.number} (${l.truckType})? Trucks on another shipment or with expired papers can’t be picked.`
        : `No ${l.truckType} truck is free with valid papers. Fix the papers or free a truck in Carrier management.`,
      guide: {
        records: a.trucks.slice(0, 12).map((t) => {
          const ok = t.matchesType && (t.status === 'READY' || t.status === 'EXPIRING');
          return {
            id: t.id,
            title: t.number,
            subtitle: t.truckType,
            meta: [t.matchesType ? '' : 'Different truck type', t.note].filter(Boolean).join(' · ') || undefined,
            badge: TRUCK_STATUS_UI[t.status]?.label ?? t.status,
            tone: TRUCK_STATUS_UI[t.status]?.tone,
            ...(ok ? { intent: { kind: 'cAssign', id: l.id, truck: t.number } as GuideIntent } : {}),
          };
        }),
        links: [page, { label: 'Open Carrier management', href: '/carrier/fleet' }],
        nav,
      },
    };
  }
  const truck = a.trucks.find((t) => t.number === intent.truck);
  const free = a.drivers.filter((d) => d.status === 'FREE');
  const usual = truck?.usualDriverId ? free.find((d) => d.id === truck.usualDriverId) : undefined;
  const ordered = usual ? [usual, ...a.drivers.filter((d) => d.id !== usual.id)] : a.drivers;
  return {
    content: free.length
      ? `Truck ${intent.truck}. Now pick the driver${usual ? ` (${usual.name} usually drives it)` : ''}. Drivers on another shipment or with a lapsed licence can’t be picked.`
      : 'No driver is free right now. Free a driver in Carrier management, or pick another truck.',
    guide: {
      records: ordered.slice(0, 12).map((d) => ({
        id: d.id,
        title: d.name,
        subtitle: [d.licenceClass, d.licenceExpiry ? `Licence to ${dateShort(d.licenceExpiry)}` : ''].filter(Boolean).join(' · ') || undefined,
        meta: d.note || undefined,
        badge: DRIVER_STATUS_UI[d.status]?.label ?? d.status,
        tone: DRIVER_STATUS_UI[d.status]?.tone,
        ...(d.status === 'FREE'
          ? {
              intent: {
                kind: 'cPrepare',
                label: `${intent.truck} with ${d.name}`,
                action: { kind: 'ASSIGN_TRUCK', args: { number: l.number, truck: intent.truck!, driver: d.name } },
              } as GuideIntent,
            }
          : {}),
      })),
      nav: [back('Pick another truck', { kind: 'cAssign', id: l.id }), CARRIER_MENU_NAV],
    },
  };
}

const field = (f: AssistantFormField): AssistantFormField => f;

/** The small form an action needs (only what the user must give; the shipment is already chosen). */
async function actionForm(intent: Extract<GuideIntent, { kind: 'cForm' }>): Promise<CarrierGuideReply> {
  const l = await getLoad(intent.id);
  const n = l.number;
  const nav = [back(n, { kind: 'cLoad', id: l.id }), CARRIER_MENU_NAV];
  const make = (
    title: string,
    content: string,
    action: GuideAction,
    fields: AssistantFormField[],
  ): CarrierGuideReply => ({
    content,
    form: { id: `${intent.form}-${l.id}-${Date.now()}`, title, fields, guided: 'action', guideAction: action },
    guide: { nav },
  });
  switch (intent.form) {
    case 'decline':
      return make(
        `Pass on ${n}`,
        `Passing tells the shipper you can’t take ${n}. Add a reason if you like, then review.`,
        { kind: 'DECLINE_OFFER', args: { number: n } },
        [
          field({
            key: 'reason',
            label: 'Reason',
            kind: 'choice',
            options: ['No truck free', 'Rate too low', 'Route not served', 'Dates don’t suit'],
            required: false,
          }),
        ],
      );
    case 'loaded':
      return make(
        `Loaded: start ${n}`,
        `When is the truck expected at the drop${l.drop ? ` (${l.drop.city})` : ''}? The shipper sees this ETA.`,
        { kind: 'ADD_TRIP_EVENT', args: { number: n, step: 'LOADED' } },
        [field({ key: 'eta', label: 'Expected arrival at drop', kind: 'datetime', required: true })],
      );
    case 'location': {
      const cities = [...new Set([l.pickup?.city, l.drop?.city].filter((c): c is string => !!c))];
      return make(
        `Location of ${n}`,
        'Where is the truck now? Pick a place or type it.',
        { kind: 'ADD_TRIP_EVENT', args: { number: n, step: 'LOCATION' } },
        [
          field({ key: 'location', label: 'Where is the truck', kind: cities.length ? 'choice' : 'text', options: cities, required: true }),
          field({ key: 'eta', label: 'New ETA at drop', kind: 'datetime', required: false }),
        ],
      );
    }
    case 'delivered':
      return make(
        `Mark ${n} delivered`,
        'How many units were received? Damaged or short units are 0 if none.',
        { kind: 'MARK_DELIVERED', args: { number: n, damagedQty: 0 } },
        [
          field({ key: 'goodQty', label: 'Units in good order', kind: 'number', required: true }),
          field({ key: 'damagedQty', label: 'Damaged or short', kind: 'number', required: false }),
          field({ key: 'remarks', label: 'Remarks', kind: 'text', required: false }),
        ],
      );
    case 'problem':
      return make(
        `Report a problem on ${n}`,
        'What happened? A breakdown or accident puts the shipment on hold and tells the shipper; a delay only tells them.',
        {
          kind: 'REPORT_PROBLEM',
          args: { number: n },
          codes: { kind: Object.fromEntries(PROBLEM_KIND_OPTIONS.map((o) => [o.label, o.value])) },
        },
        [
          field({ key: 'kind', label: 'Problem', kind: 'choice', options: PROBLEM_KIND_OPTIONS.map((o) => o.label), required: true }),
          field({ key: 'description', label: 'What happened', kind: 'text', required: true }),
        ],
      );
    case 'pod':
      return make(
        `Submit POD for ${n}`,
        `Attach the signed POD photo or PDF with the paperclip below, then enter the LR number printed on it${l.execution?.lr?.number ? ` (issued as ${l.execution.lr.number})` : ''}.`,
        { kind: 'UPLOAD_POD', args: { number: n }, withFiles: true },
        [
          field({ key: 'lrNumber', label: 'LR number on the signed copy', kind: 'text', required: true }),
          field({ key: 'remarks', label: 'Remarks', kind: 'text', required: false }),
        ],
      );
    case 'invoice':
      return make(
        `Invoice for ${n}`,
        'The app works out the amounts (contract rate, minus accepted claims). Add a detention charge only if there was one.',
        { kind: 'SEND_INVOICE', args: { number: n } },
        [field({ key: 'detention', label: 'Detention charge', kind: 'number', unit: '₹', required: false })],
      );
    case 'dispute':
      return make(
        `Dispute claim ${intent.claim ?? ''}`.trim(),
        'Say why you dispute this claim; the shipper sees your note.',
        { kind: 'RESPOND_CLAIM', args: { claim: intent.claim ?? '', accept: false } },
        [field({ key: 'note', label: 'Reason', kind: 'text', required: true })],
      );
  }
}

/** Driver advances on a shipment (read only here; giving one stays on the shipment page with its own checks). */
async function advances(id: string): Promise<CarrierGuideReply> {
  const [l, m] = await Promise.all([
    getLoad(id),
    api<TripMoney>(`/carrier/loads/${encodeURIComponent(id)}/money`),
  ]);
  const lines = [
    { label: 'Driver', value: m.driver?.name ?? '—' },
    { label: 'Advances paid', value: rupees(m.advancesPaid) },
    { label: 'Waiting for approval', value: rupees(m.advancesPending) },
    { label: 'Still available', value: rupees(m.available) },
  ];
  return {
    content: m.advances.length
      ? `Driver advances on ${l.number}:`
      : `No driver advances on ${l.number} yet. Advances are given on the shipment page.`,
    guide: {
      detail: { title: `${l.number} · driver advances`, lines },
      records: m.advances.slice(0, GUIDE_LIST_LIMIT).map((a) => ({
        id: a.id,
        title: `${a.kind === 'REVERSAL' ? 'Reversal' : 'Advance'} ${rupees(a.amount)}`,
        subtitle: `${a.purpose[0]}${a.purpose.slice(1).toLowerCase()} · ${a.mode}`,
        meta: dateTimeIST(a.createdAt),
        badge: a.status.replace(/_/g, ' ').toLowerCase(),
      })),
      links: [{ label: 'Open shipment details', href: `/carrier/shipments/${encodeURIComponent(l.id)}`, primary: true }],
      nav: [back(l.number, { kind: 'cLoad', id: l.id }), CARRIER_MENU_NAV],
    },
  };
}

async function fleet(what: 'trucks' | 'drivers' | undefined): Promise<CarrierGuideReply> {
  if (!what) {
    const [t, d] = await Promise.all([
      api<{ trucks: Truck[]; counts: { total: number; ready: number } }>('/carrier/trucks'),
      api<{ drivers: Driver[] }>('/carrier/drivers'),
    ]);
    const freeDrivers = d.drivers.filter((x) => x.status === 'FREE').length;
    return {
      content: `${t.counts.ready} of ${t.counts.total} trucks are ready and ${freeDrivers} of ${d.drivers.length} drivers are free. Which would you like to see?`,
      guide: {
        options: [
          { label: 'Trucks', hint: `${t.counts.ready}/${t.counts.total}`, intent: { kind: 'cFleet', what: 'trucks' } },
          { label: 'Drivers', hint: `${freeDrivers}/${d.drivers.length}`, intent: { kind: 'cFleet', what: 'drivers' } },
        ],
        links: [{ label: 'Open Carrier management', href: '/carrier/fleet' }],
        nav: [CARRIER_MENU_NAV],
      },
    };
  }
  const nav = [back('Fleet availability', { kind: 'cFleet' }), CARRIER_MENU_NAV];
  if (what === 'trucks') {
    const { trucks } = await api<{ trucks: Truck[] }>('/carrier/trucks');
    return {
      content: trucks.length ? `Your trucks (${trucks.length}):` : 'You have no trucks yet.',
      guide: {
        records: trucks.slice(0, 12).map((t) => ({
          id: t.id,
          title: t.number,
          subtitle: t.truckType,
          meta: [t.currentTrip ? `On ${t.currentTrip}` : '', t.note].filter(Boolean).join(' · ') || undefined,
          badge: TRUCK_STATUS_UI[t.status]?.label ?? t.status,
          tone: TRUCK_STATUS_UI[t.status]?.tone,
        })),
        links: [{ label: 'Open Carrier management › Trucks', href: '/carrier/fleet?tab=trucks' }],
        nav,
      },
    };
  }
  const { drivers } = await api<{ drivers: Driver[] }>('/carrier/drivers');
  return {
    content: drivers.length ? `Your drivers (${drivers.length}):` : 'You have no drivers yet.',
    guide: {
      records: drivers.slice(0, 12).map((d) => ({
        id: d.id,
        title: d.name,
        subtitle: d.licenceClass ? `Licence ${d.licenceClass}` : undefined,
        meta: [d.currentTrip ? `On ${d.currentTrip}` : '', d.note].filter(Boolean).join(' · ') || undefined,
        badge: DRIVER_STATUS_UI[d.status]?.label ?? d.status,
        tone: DRIVER_STATUS_UI[d.status]?.tone,
      })),
      links: [{ label: 'Open Carrier management › Drivers', href: '/carrier/fleet?tab=drivers' }],
      nav,
    },
  };
}

async function billing(user: Who): Promise<CarrierGuideReply> {
  const res = await fetchLoads('all');
  const of = (p: LoadPanel) => res.loads.filter((l) => l.panel === p);
  const queried = of('invoiced').filter((l) => l.label === 'Invoice queried').length;
  return {
    content: `Billing: pick a group. Amounts are worked out by the app from the contract rate${queried ? `; ${queried} invoice${queried === 1 ? ' was' : 's were'} queried by the shipper` : ''}.`,
    guide: {
      options: [
        { label: 'To invoice', hint: String(of('unbilled').length), intent: { kind: 'cLoads', view: 'unbilled', label: 'To invoice' } },
        { label: 'Invoiced, awaiting payment', hint: String(of('invoiced').length), intent: { kind: 'cLoads', view: 'invoiced', label: 'Invoiced' } },
        { label: 'Paid and closed', hint: String(res.counts.closed ?? 0), intent: { kind: 'cLoads', view: 'closed', label: 'Closed' } },
        ...(can(user, CARRIER_CAN.approve) ? [{ label: 'Approvals', intent: { kind: 'cApprovals' } as GuideIntent }] : []),
      ],
      links: [{ label: 'Open Delivered and billed', href: '/carrier/shipments?tab=delivered' }],
      nav: [CARRIER_MENU_NAV],
    },
  };
}

async function approvals(user: Who): Promise<CarrierGuideReply> {
  const res = await api<{ count: number; items: CarrierApproval[] }>('/carrier/approvals');
  const owner = can(user, CARRIER_CAN.owner);
  const nav = [CARRIER_MENU_NAV];
  if (!res.items.length)
    return {
      content: 'Nothing is waiting for your approval.',
      guide: { links: [{ label: 'Open Approvals', href: '/carrier/approvals' }], nav },
    };
  const invoices = res.items.filter((a) => a.kind !== 'DRIVER_ADVANCE');
  return {
    content: `${res.count} waiting for your approval. Invoices can be decided here; driver advances on the Approvals page.`,
    guide: {
      records: res.items.slice(0, GUIDE_LIST_LIMIT).map((a) => ({
        id: a.id,
        title: `${a.kindLabel} · ${a.ref}`,
        subtitle: a.summary,
        meta: a.reason || undefined,
        ...(a.tripId ? { intent: { kind: 'cLoad', id: a.tripId } as GuideIntent } : {}),
      })),
      options: owner
        ? invoices.slice(0, 3).flatMap((a) => [
            prep(`Approve invoice ${a.ref}`, 'APPROVE_CARRIER_INVOICE', { number: a.ref }),
          ])
        : [],
      links: [{ label: 'Open Approvals', href: '/carrier/approvals', primary: true }],
      nav,
    },
  };
}

async function performance(user: Who): Promise<CarrierGuideReply> {
  const h = await api<CarrierHomeRes>('/carrier/home');
  const a = h.activeStats;
  const s = h.stats;
  const lines = [
    { label: 'Active shipments', value: String(a.active) },
    { label: 'On track', value: String(a.onTrack) },
    { label: 'At risk', value: String(a.atRisk) },
    { label: 'Delayed', value: String(a.delayed) },
    { label: 'Average delay', value: a.avgDelayHours != null ? `${a.avgDelayHours} h` : '—' },
    { label: 'Quote requests open', value: String(s.openRequests.count) },
    { label: 'Trucks free tomorrow', value: `${s.freeTomorrow.count} of ${s.freeTomorrow.of}` },
  ];
  if (can(user, CARRIER_CAN.bill)) {
    lines.push(
      { label: 'To invoice', value: `${rupees(s.unbilled.amount)} (${s.unbilled.trips})` },
      { label: 'Unpaid invoices', value: `${rupees(s.unpaid.amount)} (${s.unpaid.trips})` },
    );
  }
  if (can(user, CARRIER_CAN.owner) && s.margin.pct != null)
    lines.push({ label: 'Average margin', value: `${s.margin.pct}% (floor ${s.margin.floorPct}%)` });
  return {
    content: 'Here is how your shipments are doing right now.',
    guide: {
      detail: { title: 'Performance', lines },
      options: [
        ...(a.delayed + a.atRisk > 0 ? [{ label: 'Shipments on the road', intent: { kind: 'cLoads', view: 'transit', label: 'In transit' } as GuideIntent }] : []),
        { label: 'Needs action', intent: { kind: 'cLoads', view: 'action', label: 'Needs action' } },
      ],
      links: [
        { label: 'Open Home', href: '/carrier', primary: true },
        { label: 'Open AI insights', href: '/carrier/ai-insights' },
      ],
      nav: [CARRIER_MENU_NAV],
    },
  };
}

/** While a carrier step loads: what it is looking up. */
export function carrierPendingLabel(intent: GuideIntent): string | null {
  switch (intent.kind) {
    case 'cShipments':
    case 'cLoads':
    case 'cSearch':
      return 'Looking up your shipments…';
    case 'cLoad':
    case 'cForm':
      return 'Getting the shipment…';
    case 'cAssign':
      return 'Checking your trucks and drivers…';
    case 'cPrepare':
      return 'Checking it with the app’s rules…';
    case 'cAdvances':
      return 'Getting the driver advances…';
    case 'cFleet':
      return 'Checking your fleet…';
    case 'cBilling':
    case 'cApprovals':
      return 'Checking invoices…';
    case 'cPerformance':
      return 'Working out your numbers…';
    default:
      return null;
  }
}

/** Runs one carrier step (read-only). cPrepare is not run here: it posts to the server (useAssistantGuide). */
export async function runCarrierIntent(intent: GuideIntent, user: Who): Promise<CarrierGuideReply> {
  switch (intent.kind) {
    case 'menu':
      return { content: 'What would you like to do next?', guide: { options: carrierMenu(user) } };
    case 'cShipments':
      return shipmentsMenu();
    case 'cLoads':
      return loadList(intent, user);
    case 'cSearch':
      return search(intent.q, user);
    case 'cLoad':
      return loadDetail(intent.id, user);
    case 'cAssign':
      return assign(intent);
    case 'cForm':
      return actionForm(intent);
    case 'cAdvances':
      return advances(intent.id);
    case 'cFleet':
      return fleet(intent.what);
    case 'cBilling':
      return billing(user);
    case 'cApprovals':
      return approvals(user);
    case 'cPerformance':
      return performance(user);
    default:
      throw new Error(`${intent.kind} is not a carrier step`);
  }
}

/** The form's answers as the action's arguments (option labels turned into codes; empty answers left out). */
export function actionArgs(action: GuideAction, values: Record<string, string>): GuideAction['args'] {
  const args: GuideAction['args'] = { ...action.args };
  for (const [k, v] of Object.entries(values)) {
    const t = v.trim();
    if (!t) continue;
    args[k] = action.codes?.[k]?.[t] ?? t;
  }
  return args;
}
