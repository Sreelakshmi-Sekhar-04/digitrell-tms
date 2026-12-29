import { api } from '@/lib/api';
import { dateShort, dateTimeIST } from '@/utils/date.utils';
import { rupees, tonnes } from '@/utils/format.utils';
import { hasRole, licenceCovers } from '@/utils/carrier.utils';
import { acceptNow, assignNow, assignStepFor, inviteNow, laterReply, loginGapReply, type DirectReply } from '@/utils/assistant-guide.assign';
import { CARRIER_CAN, CARRIER_GUIDE_MENU, GUIDE_LIST_LIMIT } from '@/constants/assistant.constants';
import { CARRIER_REASON_OPTIONS } from '@/constants/carrier.reasons';
import { carrierDocsStep } from '@/utils/assistant-docs.reply';
import { carrierDocs } from '@/utils/assistant-docs.utils';
import {
  CLAIM_STATUS_LABELS,
  DRIVER_STATUS_UI,
  FIX_OPTIONS,
  LOADS_TABS,
  PAYER_OPTIONS,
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
  tripId?: string;
  trip?: { number: string };
  content: string;
  guide?: import('@/types/assistant.types').GuideBlock;
  form?: AssistantForm;
}

type Who = SessionUser | null;
const can = (user: Who, roles: readonly string[]) => hasRole(user, ...roles);

export const CARRIER_MENU_NAV: GuideOption = { label: 'Main menu', intent: { kind: 'menu' } };
const back = (label: string, intent: GuideIntent): GuideOption => ({ label: `← ${label}`, intent });

// Next steps every carrier role may take, so no reply is a dead end.
const AVAILABLE: GuideOption = {
  label: 'Available shipments',
  intent: { kind: 'cLoads', view: 'offers', label: 'Available shipments' },
};
const MANAGE: GuideOption = {
  label: 'Manage trips',
  intent: { kind: 'cLoads', view: 'status', label: 'Ready for pickup and in transit' },
};
const VIEW_ALL: GuideOption = { label: 'View shipments', intent: { kind: 'cShipments' } };
const FLEET: GuideOption = { label: 'Fleet availability', intent: { kind: 'cFleet' } };
const ASK: GuideOption = { label: 'Ask something else', intent: { kind: 'other' } };

/** Useful next steps for this user (Manage trips only for the roles that run trips), minus the ones named in `skip`. */
const nextSteps = (user: Who, skip: string[] = []): GuideOption[] =>
  [AVAILABLE, ...(can(user, CARRIER_CAN.run) ? [MANAGE] : []), VIEW_ALL, ASK].filter((o) => !skip.includes(o.label));

/** The menu options this user's roles allow (the API enforces the same roles on every call). */
export const carrierMenu = (user: Who): GuideOption[] =>
  CARRIER_GUIDE_MENU.filter((o) => !o.roles || can(user, o.roles)).map(({ label, intent }) => ({ label, intent }));

/** Which loads a view lists: a Shipments tab (API group), optionally narrowed to some stages (panels). */
const VIEWS: Record<CarrierLoadView, { group: LoadsTabId; panels?: LoadPanel[]; empty: string }> = {
  all: { group: 'all', empty: 'You have no shipments yet.' },
  action: { group: 'action', empty: 'Good news, nothing needs you right now.' },
  transit: { group: 'transit', empty: 'No shipments are on the road right now.' },
  delivered: { group: 'delivered', empty: 'No delivered shipments yet.' },
  closed: { group: 'closed', empty: 'No closed shipments yet.' },
  offers: { group: 'all', panels: ['offer'], empty: 'No new shipments are waiting for your answer right now.' },
  lr: { group: 'all', panels: ['assigned'], empty: 'No shipments are waiting for an LR right now.' },
  assign: { group: 'all', panels: ['won', 'assigned'], empty: 'No shipments are waiting for a truck right now.' },
  status: { group: 'all', panels: ['ready', 'transit'], empty: 'No trips are ready for pickup or on the road right now.' },
  report: { group: 'all', panels: ['transit'], empty: 'No trips are on the road, so there is nothing to report on.' },
  hold: { group: 'all', panels: ['hold'], empty: 'No shipments are on hold, so there are no open problems.' },
  pod: { group: 'all', panels: ['delivered'], empty: 'No delivered shipments are waiting for a POD.' },
  unbilled: { group: 'all', panels: ['unbilled'], empty: 'Nothing is waiting to be invoiced.' },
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

function listText(total: number, shown: number, noun: string, suffix = '') {
  return total > shown
    ? `Here are ${shown} of ${total} ${noun}${suffix}.`
    : `Here ${total === 1 ? 'is' : 'are'} ${total} ${noun}${suffix}.`;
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
  if (!loads.length) {
    const skip = [
      ...(intent.view === 'offers' ? [AVAILABLE.label] : []),
      ...(intent.view === 'status' ? [MANAGE.label] : []),
      ...(isTab ? [VIEW_ALL.label] : []),
    ];
    return {
      content: intent.filter ? 'Nothing matches that filter.' : v.empty,
      guide: {
        options: [...extra, ...(intent.filter ? [{ label: 'Clear filter', intent: { ...intent, filter: undefined } }] : []), ...nextSteps(user, skip)],
        links: [{ label: 'Open Shipments', href: pagePath(intent.view) }],
        nav,
      },
    };
  }
  const shown = loads.slice(0, GUIDE_LIST_LIMIT);
  const filterNote = intent.filter
    ? ` (${FILTER_LABEL[intent.filter.field].toLowerCase()} ${intent.filter.value})`
    : '';
  return {
    content: `${listText(loads.length, shown.length, 'shipments', filterNote)} Tap one and I’ll show what you can do with it.`,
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
    content: 'Sure. Which shipments would you like to see?',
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
      content: `I couldn’t find a shipment for “${q}”. Try the shipment number, the shipper or a city.`,
      guide: {
        search: { placeholder: 'Shipment number, shipper or city', target: 'load' },
        options: [VIEW_ALL, { label: 'Ask the assistant instead', intent: { kind: 'ask', text: q } }, AVAILABLE],
        nav: [CARRIER_MENU_NAV],
      },
    };
  const shown = res.loads.slice(0, GUIDE_LIST_LIMIT);
  return {
    content: `${listText(res.loads.length, shown.length, `shipments that match “${q}”`)} Which one do you mean?`,
    guide: {
      records: shown.map(loadRecord),
      links: [{ label: 'See all matches in Shipments', href: `/carrier/shipments?q=${encodeURIComponent(q)}` }],
      nav: [CARRIER_MENU_NAV],
    },
  };
}

const getLoad = (id: string) =>
  api<{ load: LoadDetail }>(`/carrier/loads/${encodeURIComponent(id)}`).then((r) => r.load);

const prep = (label: string, kind: string, args: GuideAction['args']): GuideOption => ({
  label,
  intent: { kind: 'cPrepare', label, action: { kind, args } },
});
const form = (label: string, l: LoadDetail, f: CarrierFormKind, claim?: string): GuideOption => ({
  label,
  intent: { kind: 'cForm', id: l.id, form: f, ...(claim ? { claim } : {}) },
});

/**
 * A shipment on hold, as the load page's HoldPanel allows: propose (or replace) the fix, and resume once it is done. A
 * refusal is the shipper's to decide, and an approved fix can no longer be replaced (the server refuses it).
 */
function holdOptions(l: LoadDetail, user: Who): GuideOption[] {
  const ex = l.execution?.exception;
  if (!ex || ex.kind === 'REFUSED' || !can(user, CARRIER_CAN.run)) return [];
  const fix = (label: string): GuideOption => ({ label, intent: { kind: 'cFix', id: l.id } });
  if (ex.status === 'REJECTED') return [fix('Propose another fix')];
  if (!ex.proposal?.label) return [fix('Propose a fix')];
  if (ex.status === 'AWAITING_SHIPPER') return [fix('Change the fix')];
  const resume = form('Fix done: resume trip', l, 'resume');
  return ex.status === 'OPEN' ? [resume, fix('Change the fix')] : ex.status === 'APPROVED' ? [resume] : [];
}

/** What to say about a held shipment that the buttons alone do not. */
function holdLine(l: LoadDetail): string | null {
  const ex = l.panel === 'hold' ? l.execution?.exception : null;
  if (ex?.kind === 'REFUSED')
    return `Delivery of ${l.number} was refused. The shipper decides what happens next; keep the goods on the truck.`;
  if (ex?.status === 'AWAITING_SHIPPER') return `The shipper has yet to approve the extra cost on ${l.number}.`;
  return null;
}

/** Proposing a fix by taps: the kind, then for a swap a free truck and driver (only those HoldPanel lists), then the form. */
async function fixStep(intent: Extract<GuideIntent, { kind: 'cFix' }>, user: Who): Promise<CarrierGuideReply> {
  const l = await getLoad(intent.id);
  const n = l.number;
  const nav = [back(n, { kind: 'cLoad', id: l.id }), CARRIER_MENU_NAV];
  const links = [{ label: 'Open shipment details', href: `/carrier/shipments/${encodeURIComponent(l.id)}` }];
  if (!holdOptions(l, user).some((o) => o.intent.kind === 'cFix'))
    return { content: holdLine(l) ?? `${n} has no fix to propose right now (${l.label}).`, guide: { links, nav } };
  const kinds = (without?: string): GuideOption[] =>
    FIX_OPTIONS.filter((o) => o.value !== without).map((o) => ({ label: o.label, intent: { kind: 'cFix', id: l.id, fix: o.value } }));
  if (!intent.fix) return { content: `How will you fix ${n}?`, guide: { visible: FIX_OPTIONS.length, options: kinds(), nav } };

  const x = l.execution!;
  if (intent.fix === 'SWAP') {
    const trucks = (x.swapOptions?.trucks ?? []).filter(
      (t) => t.id !== x.truckId && t.matchesType && (t.status === 'READY' || t.status === 'EXPIRING'),
    );
    const truck = trucks.find((t) => t.number === intent.truck);
    const none = (content: string): CarrierGuideReply => ({
      content: `${content} Pick another way to fix it. A document override is done on the shipment page.`,
      guide: { visible: 3, options: kinds('SWAP'), links, nav },
    });
    if (!truck)
      return trucks.length
        ? {
            content: `Which truck takes over ${n}?`,
            guide: {
              records: trucks.slice(0, 12).map((t) => ({
                id: t.id,
                title: t.number,
                subtitle: t.truckType,
                meta: t.note || undefined,
                intent: { kind: 'cFix', id: l.id, fix: 'SWAP', truck: t.number } as GuideIntent,
              })),
              links,
              nav,
            },
          }
        : none(`No truck is free to swap to for ${n}.`);
    const drivers = (x.swapOptions?.drivers ?? []).filter((d) => d.status === 'FREE' && licenceCovers(d.licenceClass, truck));
    if (!drivers.some((d) => d.name === intent.driver))
      return drivers.length
        ? {
            content: `Who drives ${truck.number}?`,
            guide: {
              records: drivers.slice(0, 12).map((d) => ({
                id: d.id,
                title: d.name,
                subtitle: d.licenceClass ?? undefined,
                intent: { kind: 'cFix', id: l.id, fix: 'SWAP', truck: truck.number, driver: d.name } as GuideIntent,
              })),
              nav,
            },
          }
        : none(`No free driver can drive ${truck.number}.`);
  }

  const action: GuideAction = {
    kind: 'PROPOSE_FIX',
    args: { number: n, fix: intent.fix, ...(intent.fix === 'SWAP' ? { swapTruck: intent.truck!, swapDriver: intent.driver! } : {}) },
    codes: { payer: Object.fromEntries(PAYER_OPTIONS.map((o) => [o.label, o.value])) },
  };
  const fields: AssistantFormField[] = [
    field({
      key: 'fixLabel',
      label: 'What will be done',
      kind: 'text',
      required: true,
      question: 'What will you do? The shipper and the driver see this, so leave out amounts (up to 120 characters).',
      help: 'A short line, for example: mechanic on the way, two hours.',
    }),
    field({
      key: 'newEta',
      label: 'New ETA at drop',
      kind: 'datetime',
      required: false,
      each: true,
      question: 'Is there a new arrival time at the drop?',
      help: 'Only add one if it changes. Otherwise skip.',
    }),
    field({
      key: 'extraCost',
      label: 'Extra cost',
      kind: 'number',
      unit: '₹',
      required: false,
      each: true,
      question: 'Will there be an extra cost? Type the amount, or skip.',
      help: 'Skip if there is none. A cost charged to the shipper needs their approval.',
    }),
    field({
      key: 'payer',
      label: 'Who pays',
      kind: 'choice',
      options: PAYER_OPTIONS.map((o) => o.label),
      required: true,
      askIf: 'extraCost',
      question: 'Who pays the extra cost?',
      help: 'If the shipper pays, the fix waits for their approval.',
    }),
  ];
  return {
    content: `Let’s propose the fix for ${n}.`,
    form: { id: `fix-${l.id}-${Date.now()}`, title: `Fix for ${n}`, fields, guided: 'action', guideAction: action },
    guide: { nav },
  };
}

/**
 * The message that follows a confirmed card: after a fix, the next step on the held shipment; after an assignment or a
 * swap, the warning when the driver is not on the app. Null when there is nothing to add.
 */
export async function afterCardStep(
  kind: string,
  result: { tripId?: string; tripNumber?: string; swapped?: boolean },
  user: Who,
): Promise<DirectReply | null> {
  const { tripId: id, tripNumber } = result;
  if (!id) return null;
  if (kind === 'ASSIGN_TRUCK' || (kind === 'RESOLVE_PROBLEM' && result.swapped)) return loginGapReply(id, tripNumber ?? '', user);
  if (kind !== 'PROPOSE_FIX') return null;
  const l = await getLoad(id);
  const options = holdOptions(l, user);
  if (!options.length) return null;
  return {
    content: holdLine(l) ?? `When the fix for **${l.number}** is done, resume the trip.`,
    guide: { options: [...options, { label: 'View', intent: { kind: 'cLoad', id } }] },
  };
}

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
        out.push({ label: `Accept${l.amount != null ? ` at ${rupees(l.amount)}` : ''}`, intent: { kind: 'nAccept', id: l.id } });
      out.push(form('Pass', l, 'decline'));
      break;
    case 'won':
    case 'assigned':
      if (can(user, CARRIER_CAN.assign))
        out.push({
          label: l.panel === 'won' ? 'Assign truck and driver' : 'Change truck or driver',
          intent: { kind: 'cAssign', id: l.id },
        });
      if (l.panel === 'assigned' && can(user, CARRIER_CAN.assign)) out.push(form('Issue LR', l, 'lr'));
      break;
    case 'ready':
      if (!can(user, CARRIER_CAN.run) || !x) break;
      if (!x.tracking.reachedPickup)
        out.push(prep('Reached pickup', 'ADD_TRIP_EVENT', { number: n, step: 'REACHED_PICKUP' }));
      else out.push(prep('Loaded: start trip', 'ADD_TRIP_EVENT', { number: n, step: 'LOADED' }));
      break;
    case 'transit':
      if (!can(user, CARRIER_CAN.run) || !x) break;
      if (!x.tracking.reachedDrop) {
        out.push(form('Update location', l, 'location'));
        out.push(prep('Reached drop', 'ADD_TRIP_EVENT', { number: n, step: 'REACHED_DROP' }));
      } else out.push(form('Mark delivered', l, 'delivered'));
      out.push(form('Report a problem', l, 'problem'));
      break;
    case 'hold':
      out.push(...holdOptions(l, user));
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
  add('Deliver by', l.expectedDeliveryAt ? dateTimeIST(l.expectedDeliveryAt) : null);
  add('Truck type', [l.truckType, l.bodyType].filter(Boolean).join(' · '));
  add('Material', [l.material, l.weightTonnes != null ? tonnes(l.weightTonnes) : ''].filter(Boolean).join(' · '));
  add(l.panel === 'offer' ? 'Contract rate' : l.panel === 'quoted' ? 'Your quote' : 'Freight', l.amount != null ? rupees(l.amount) : null);
  add('Answer by', l.panel === 'offer' && l.respondBy ? dateTimeIST(l.respondBy) : null);
  if (x) {
    add('Truck', [x.truckNumber, x.driverName].filter(Boolean).join(' · '));
    add('LR', x.lr?.number);
    add('Reported arrival', x.eta ? dateTimeIST(x.eta) : null);
    add(
      'Last location',
      x.lastLocation ? `${x.lastLocation}${x.lastUpdateAt ? ` (${dateTimeIST(x.lastUpdateAt)})` : ''}` : null,
    );
    if (x.tracking.events.length) add('Milestones', x.tracking.events.map((e) => e.label).join(' → '));
    if (x.exception)
      add(
        'Problem',
        `${x.exception.kind[0]}${x.exception.kind.slice(1).toLowerCase()}: ${x.exception.description} (${x.exception.status.replace(/_/g, ' ').toLowerCase()})`,
      );
    if (x.exception?.proposal?.label) add('Fix', x.exception.proposal.label);
    if (x.deliveredAt)
      add(
        'Delivered',
        `${dateTimeIST(x.deliveredAt)} · ${x.goodQty ?? 0} good, ${x.damagedQty ?? 0} damaged${x.shortQty ? `, ${x.shortQty} missing` : ''}`,
      );
    if (x.pod)
      add(
        'POD',
        x.pod.accepted ? 'Accepted' : x.pod.uploaded ? 'Uploaded, waiting for the shipper' : 'Not uploaded yet',
      );
    for (const c of x.claims)
      add(`Claim ${c.number}`, `${rupees(c.amount)} · ${CLAIM_STATUS_LABELS[c.status] ?? c.status}`);
    // Invoice amounts only for the roles that bill (owner, accounts).
    if (can(user, CARRIER_CAN.bill)) {
      if (x.invoice)
        add(
          'Invoice',
          `${x.invoice.number} · ${rupees(x.invoice.total)} · ${x.invoice.paidAt ? `paid ${dateShort(x.invoice.paidAt)}` : `${x.invoice.status.toLowerCase()}, due ${dateShort(x.invoice.dueDate)}${x.invoice.overdue ? ' (overdue)' : ''}`}`,
        );
      else if (x.billing)
        add('To invoice', `${rupees(x.billing.total)}${x.billing.blocked ? ` · ${x.billing.blocked.message}` : ''}`);
      if (x.invoice?.queryReason) add('Shipper’s query', x.invoice.queryReason);
    }
  }
  add('Next step', l.nextStep);
  const options = loadOptions(l, user);
  const nDocs = carrierDocs(l, [], can(user, CARRIER_CAN.bill)).length;
  const docsOption: GuideOption[] = nDocs ? [{ label: 'Documents', hint: String(nDocs), intent: { kind: 'docs', id: l.id } }] : [];
  // A broadcast without a contract rate: the carrier types its own rate on the shipment page (its quote form).
  const price = l.offer?.action === 'QUOTE' && can(user, CARRIER_CAN.answer);
  const held = holdLine(l);
  return {
    content: held
      ? held
      : price
      ? l.panel === 'quoted'
        ? `Your quote for ${l.number} is with the shipper. You can still change it on the shipment page.`
        : `${l.number} needs a rate from you. Open it to enter your rate, or tell the shipper you’ll pass.`
      : options.length
      ? `Here’s ${l.number}. What would you like to do with it?`
      : `Here’s ${l.number}. There’s nothing for you to do on it right now.`,
    guide: {
      detail: { title: l.number, badge: l.label, tone: l.tone, lines },
      options: [...(options.length ? options : nextSteps(user)), ...docsOption],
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

/** One tap: the suggested free truck and its driver, first in the list (the server picks the same pair when none is named). */
function suggestedRecord(l: LoadDetail, direct = false) {
  const a = l.execution!.assignment!;
  if (!a.suggested || l.panel !== 'won') return [];
  const t = a.trucks.find((x) => x.id === a.suggested!.truckId);
  const d = a.drivers.find((x) => x.id === a.suggested!.driverId);
  return [
    {
      id: 'suggested',
      title: `Suggested: ${t?.number ?? 'truck'}`,
      subtitle: `with ${d?.name ?? 'driver'}`,
      meta: a.suggested.reason,
      badge: 'Suggested',
      tone: 'success' as const,
      intent: direct && a.suggested ? ({ kind: 'nAssign', id: l.id, truckId: a.suggested.truckId, driverId: a.suggested.driverId } as GuideIntent) : prep('Suggested truck and driver', 'ASSIGN_TRUCK', { number: l.number }).intent,
    },
  ];
}

/** Assign: pick a truck from the load's own list (type match, papers, free), then a free driver; then the card. */
async function assign(intent: Extract<GuideIntent, { kind: 'cAssign' }>, user: Who): Promise<CarrierGuideReply> {
  const l = await getLoad(intent.id);
  const a = l.execution?.assignment;
  const nav = [back(l.number, { kind: 'cLoad', id: l.id }), CARRIER_MENU_NAV];
  const page = { label: 'Open shipment details', href: `/carrier/shipments/${encodeURIComponent(l.id)}` };
  if (!a)
    return {
      content: `${l.number} doesn’t need a truck right now (${l.label}).`,
      guide: { options: nextSteps(user), links: [page], nav },
    };
  const isUsable = (t: (typeof a.trucks)[number]) => t.matchesType && (t.status === 'READY' || t.status === 'EXPIRING');
  if (!intent.truck) {
    const usable = a.trucks.filter(isUsable);
    const sorted = [...usable, ...a.trucks.filter((t) => !isUsable(t))];
    return {
      content: usable.length
        ? `Which truck should take ${l.number}?${l.truckType ? ` It needs a ${l.truckType}.` : ''} I’ve put the ones you can use first.`
        : `None of your trucks can take ${l.number} right now${l.truckType ? ` (it needs a ${l.truckType} that is free with valid papers)` : ''}. Let’s look at your fleet.`,
      guide: {
        options: usable.length ? [] : [FLEET, VIEW_ALL],
        records: [...suggestedRecord(l, intent.direct), ...sorted.slice(0, 12).map((t) => {
          const ok = isUsable(t);
          return {
            id: t.id,
            title: t.number,
            subtitle: t.truckType,
            meta: [t.matchesType ? '' : 'Different truck type', t.note].filter(Boolean).join(' · ') || undefined,
            badge: TRUCK_STATUS_UI[t.status]?.label ?? t.status,
            tone: TRUCK_STATUS_UI[t.status]?.tone,
            ...(ok ? { intent: { kind: 'cAssign', id: l.id, truck: t.number, ...(intent.direct ? { direct: true } : {}) } as GuideIntent } : {}),
          };
        })],
        links: [page, { label: 'Open Carrier management', href: '/carrier/fleet' }],
        nav,
      },
    };
  }
  const truck = a.trucks.find((t) => t.number === intent.truck);
  const free = a.drivers.filter((d) => d.status === 'FREE');
  const usual = truck?.usualDriverId ? free.find((d) => d.id === truck.usualDriverId) : undefined;
  const rest = a.drivers.filter((d) => d.id !== usual?.id);
  const ordered = [...(usual ? [usual] : []), ...rest.filter((d) => d.status === 'FREE'), ...rest.filter((d) => d.status !== 'FREE')];
  return {
    content: free.length
      ? `Good, ${intent.truck}. Who should drive it?${usual ? ` ${usual.name} usually does.` : ''}`
      : `No driver is free for ${intent.truck} right now. You can pick another truck, or check your fleet.`,
    guide: {
      options: free.length ? [] : [FLEET, VIEW_ALL],
      records: ordered.slice(0, 12).map((d) => ({
        id: d.id,
        title: d.name,
        subtitle:
          [d.licenceClass, d.licenceExpiry ? `Licence to ${dateShort(d.licenceExpiry)}` : '']
            .filter(Boolean)
            .join(' · ') || undefined,
        meta: d.note || undefined,
        badge: DRIVER_STATUS_UI[d.status as keyof typeof DRIVER_STATUS_UI]?.label ?? d.status,
        tone: DRIVER_STATUS_UI[d.status as keyof typeof DRIVER_STATUS_UI]?.tone,
        ...(d.status === 'FREE' && intent.direct && truck
          ? { intent: { kind: 'nAssign', id: l.id, truckId: truck.id, driverId: d.id } as GuideIntent }
          : d.status === 'FREE'
          ? {
              intent: {
                kind: 'cPrepare',
                label: `${intent.truck} with ${d.name}`,
                action: { kind: 'ASSIGN_TRUCK', args: { number: l.number, truck: intent.truck!, driver: d.name } },
              } as GuideIntent,
            }
          : {}),
      })),
      nav: [back('Pick another truck', { kind: 'cAssign', id: l.id, ...(intent.direct ? { direct: true } : {}) }), CARRIER_MENU_NAV],
    },
  };
}

const field = (f: AssistantFormField): AssistantFormField => f;

/** The LR series is not set: say who can set it, open the card, and carry on from the same chat afterwards. */
function noLrSeries(l: LoadDetail, user: Who): CarrierGuideReply {
  const owner = can(user, ['OWNER']);
  return {
    content: `I can’t issue the LR for ${l.number} yet: your LR series (the numbering for your lorry receipts) isn’t set. ${
      owner
        ? 'Set it in Company profile, then come back here.'
        : 'Only an Owner can set it, so please ask your owner to do it in Company profile, then come back here.'
    }`,
    guide: {
      options: [{ label: `Issue LR for ${l.number}`, intent: { kind: 'cForm', id: l.id, form: 'lr' } }],
      links: [{ label: 'Open LR series', href: '/carrier/fleet?tab=profile#lr-series', primary: true }],
      nav: [back(l.number, { kind: 'cLoad', id: l.id }), CARRIER_MENU_NAV],
    },
  };
}

/** The small form an action needs (only what the user must give; the shipment is already chosen). */
async function actionForm(intent: Extract<GuideIntent, { kind: 'cForm' }>, user: Who): Promise<CarrierGuideReply> {
  const l = await getLoad(intent.id);
  const n = l.number;
  const nav = [back(n, { kind: 'cLoad', id: l.id }), CARRIER_MENU_NAV];
  // `content` is the short lead-in; `intro` is said once before the first question.
  const make = (
    title: string,
    content: string,
    intro: string | undefined,
    action: GuideAction,
    fields: AssistantFormField[],
  ): CarrierGuideReply => ({
    content,
    form: { id: `${intent.form}-${l.id}-${Date.now()}`, title, intro, fields, guided: 'action', guideAction: action },
    guide: { nav },
  });
  // One-tap unit count, only when every cargo line of this shipment has a package count.
  const totalUnits = l.materials.length && l.materials.every((m) => m.packageQty > 0)
    ? l.materials.reduce((s, m) => s + m.packageQty, 0)
    : null;
  switch (intent.form) {
    case 'resume':
      return make(
        `Resume ${n}`,
        `Good, let’s get ${n} moving again.`,
        undefined,
        { kind: 'RESOLVE_PROBLEM', args: { number: n } },
        [
          field({
            key: 'newEta',
            label: 'New ETA at drop',
            kind: 'datetime',
            required: false,
            question: 'Is there a new arrival time at the drop?',
            help: 'Only add one if it changed. Otherwise skip.',
          }),
        ],
      );
    case 'decline':
      return make(
        `Pass on ${n}`,
        `Okay, let’s pass on ${n}.`,
        'Nothing is sent until you confirm. The shipper is told you can’t take this one.',
        { kind: 'DECLINE_OFFER', args: { number: n } },
        [
          field({
            key: 'reason',
            label: 'Reason',
            kind: 'choice',
            options: ['No truck free', 'Rate too low', 'Route not served', 'Dates don’t suit'],
            required: false,
            question: 'Reason for passing? (shown to the shipper, up to 200 characters)',
            help: 'A reason is optional. It helps the shipper plan, but you can pass without one.',
          }),
        ],
      );
    case 'lr': {
      // No LR can be issued without the carrier's series, so say that before asking for the e-way bill.
      const { lrSeries } = await api<{ lrSeries: unknown }>('/carrier/lr-series');
      if (!lrSeries) return noLrSeries(l, user);
      return make(
        `LR for ${n}`,
        `Let’s issue the LR for ${n}.`,
        undefined,
        { kind: 'ISSUE_LR', args: { number: n } },
        [
          field({
            key: 'ewayBill',
            label: 'E-way bill no.',
            kind: 'text',
            required: false,
            question: `E-way bill no. for ${n}? Type the 12 digits, or tap No e-way bill.`,
            help: 'The 12-digit number on the e-way bill. If there is none, tap No e-way bill.',
          }),
        ],
      );
    }
    case 'location': {
      const cities = [...new Set([l.pickup?.city, l.drop?.city].filter((c): c is string => !!c))];
      return make(
        `Location of ${n}`,
        `Let’s update where ${n} is.`,
        undefined,
        {
          kind: 'ADD_TRIP_EVENT',
          args: { number: n, step: 'LOCATION' },
          codes: { reasonCategory: Object.fromEntries(CARRIER_REASON_OPTIONS.map((o) => [o.label, o.value])) },
        },
        [
          field({
            key: 'location',
            label: 'Where is the truck',
            kind: cities.length ? 'choice' : 'text',
            options: cities,
            required: true,
            question: 'Where is the truck right now?',
            help: 'Pick a city, or type the nearest town or highway stop.',
          }),
          field({
            key: 'eta',
            label: 'New ETA at drop',
            kind: 'datetime',
            required: false,
            question: 'Has the arrival time at the drop changed?',
            help: 'Only add a time if it changed. Otherwise skip and the earlier time stays.',
          }),
          // Asked only when the server refuses a late time without them (askIf names an answer that never exists).
          field({
            key: 'reasonCategory',
            label: 'Reason for delay',
            kind: 'choice',
            options: CARRIER_REASON_OPTIONS.map((o) => o.label),
            required: true,
            askIf: 'serverAsks',
            question: 'What is the reason for the delay? (shown to the shipper)',
            help: 'Pick the closest reason.',
          }),
          field({
            key: 'reasonNote',
            label: 'Note on the delay',
            kind: 'text',
            required: true,
            askIf: 'serverAsks',
            question: 'Add a short note on the delay (shown to the shipper).',
            help: 'A few words are enough.',
          }),
        ],
      );
    }
    case 'delivered':
      return make(
        `Mark ${n} delivered`,
        `Nice, ${n} has reached the drop.`,
        `I’ll ask for the delivery code the consignee received, then the units: good, damaged and missing${l.execution?.booked != null ? `, adding up to the ${l.execution.booked} booked` : ''}. If the consignee refused the goods, record the refusal on the load page instead.`,
        { kind: 'MARK_DELIVERED', args: { number: n, damagedQty: 0, shortQty: 0 } },
        [
          field({
            key: 'otp',
            label: 'Delivery code from the consignee',
            kind: 'text',
            required: l.execution?.deliveryCode?.confirmedAt == null,
            question: 'What is the delivery code the consignee received?',
            help: 'The consignee got a 6-digit code by SMS when the truck reached the drop. Ask for it after unloading and counting.',
          }),
          field({
            key: 'goodQty',
            label: 'Units in good order',
            kind: 'number',
            required: true,
            question: 'How many units were received in good order?',
            help: 'Count what the receiver accepted. If you are unsure, check the delivery challan or ask the receiver.',
            ...(totalUnits != null ? { quick: [String(totalUnits)] } : {}),
          }),
          field({
            key: 'damagedQty',
            label: 'Damaged',
            kind: 'number',
            required: false,
            question: 'Were any units damaged?',
            help: 'Enter the number of units that arrived damaged. If none, skip this.',
          }),
          field({
            key: 'shortQty',
            label: 'Missing',
            kind: 'number',
            required: false,
            question: 'Were any units missing?',
            help: 'Enter the number of units that did not arrive. If none, skip this.',
          }),
          field({
            key: 'remarks',
            label: 'Remarks',
            kind: 'text',
            required: false,
            question: 'Anything the shipper should know about the delivery? (shown to the shipper, up to 200 characters)',
            help: 'A short note is enough, for example who received it. You can skip this.',
          }),
        ],
      );
    case 'problem':
      return make(
        `Report a problem on ${n}`,
        `I’m sorry to hear that. Let’s report it on ${n}.`,
        'A breakdown or accident puts the shipment on hold and tells the shipper. A delay only tells them.',
        {
          kind: 'REPORT_PROBLEM',
          args: { number: n },
          codes: { kind: Object.fromEntries(PROBLEM_KIND_OPTIONS.map((o) => [o.label, o.value])) },
        },
        [
          field({
            key: 'kind',
            label: 'Problem',
            kind: 'choice',
            options: PROBLEM_KIND_OPTIONS.map((o) => o.label),
            required: true,
            question: 'What kind of problem is it?',
            help: 'Pick the closest one. You can explain the details next.',
          }),
          field({
            key: 'description',
            label: 'What happened',
            kind: 'text',
            required: true,
            question: 'What happened? The shipper and the driver see this, so leave out amounts (up to 200 characters).',
            help: 'Say what happened, where, and how long you think it will take to sort out.',
          }),
        ],
      );
    case 'pod':
      return make(
        `Submit POD for ${n}`,
        `Let’s send the POD for ${n}.`,
        'First attach the signed POD photo or PDF with the paperclip. Then I’ll ask for the LR number.',
        { kind: 'UPLOAD_POD', args: { number: n }, withFiles: true },
        [
          field({
            key: 'lrNumber',
            label: 'LR number on the signed copy',
            kind: 'text',
            required: true,
            question: 'What LR number is printed on the signed copy?',
            help: `Read it off the signed paper copy${l.execution?.lr?.number ? ` (we issued ${l.execution.lr.number}, and the paper should match)` : ''}.`,
          }),
          field({
            key: 'remarks',
            label: 'Remarks',
            kind: 'text',
            required: false,
            question: 'Any remarks to add with the POD? (shown to the shipper, up to 200 characters)',
            help: 'For example if the receiver wrote a note on the copy. You can skip this.',
          }),
        ],
      );
    case 'invoice':
      return make(
        `Invoice for ${n}`,
        `Let’s send the invoice for ${n}.`,
        'The app works out the amounts from the contract rate, less any accepted claims.',
        { kind: 'SEND_INVOICE', args: { number: n } },
        [
          field({
            key: 'detention',
            label: 'Detention charge',
            kind: 'number',
            unit: '₹',
            required: false,
            question: 'Was there a detention charge to add?',
            help: 'Detention is what you charge when the truck waited at pickup or drop. If there was none, skip this.',
          }),
        ],
      );
    case 'dispute':
      return make(
        `Dispute claim ${intent.claim ?? ''}`.trim(),
        `Okay, let’s dispute claim ${intent.claim ?? ''}.`.replace(' .', '.'),
        'The shipper will read your note.',
        { kind: 'RESPOND_CLAIM', args: { claim: intent.claim ?? '', accept: false } },
        [
          field({
            key: 'note',
            label: 'Reason',
            kind: 'text',
            required: true,
            question: 'Why do you dispute this claim? (shown to the shipper, up to 200 characters)',
            help: 'Say it in a line or two, for example what was actually delivered or what was agreed.',
          }),
        ],
      );
  }
}

/** Driver advances on a shipment (read only here; giving one stays on the shipment page with its own checks). */
async function advances(id: string, user: Who): Promise<CarrierGuideReply> {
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
      ? `Here are the driver advances on ${l.number}.`
      : `No driver advances on ${l.number} yet. You can give one from the shipment page.`,
    guide: {
      options: m.advances.length ? [] : nextSteps(user),
      detail: { title: `${l.number} · driver advances`, lines },
      records: m.advances.slice(0, GUIDE_LIST_LIMIT).map((a) => ({
        id: a.id,
        title: `${a.kind === 'REVERSAL' ? 'Reversal' : 'Advance'} ${rupees(a.amount)}`,
        subtitle: `${a.purpose[0]}${a.purpose.slice(1).toLowerCase()} · ${a.mode}`,
        meta: dateTimeIST(a.createdAt),
        badge: a.status.replace(/_/g, ' ').toLowerCase(),
      })),
      links: [
        { label: 'Open shipment details', href: `/carrier/shipments/${encodeURIComponent(l.id)}`, primary: true },
      ],
      nav: [back(l.number, { kind: 'cLoad', id: l.id }), CARRIER_MENU_NAV],
    },
  };
}

async function fleet(what: 'trucks' | 'drivers' | undefined): Promise<CarrierGuideReply> {
  if (!what) {
    // The same date-aware data as the Availability page: who is free right now.
    const av = await api<{ counts: { trucksFree: number; trucks: number; driversFree: number; drivers: number } }>('/carrier/fleet/availability?days=1');
    const [t, d] = [
      { counts: { ready: av.counts.trucksFree, total: av.counts.trucks } },
      { drivers: { length: av.counts.drivers } },
    ];
    const freeDrivers = av.counts.driversFree;
    return {
      content: `${t.counts.ready} of your ${t.counts.total} trucks are free now, and ${freeDrivers} of ${d.drivers.length} drivers are free. For another day or time, open the availability page. Want to see the trucks or the drivers?`,
      guide: {
        options: [
          { label: 'Trucks', hint: `${t.counts.ready}/${t.counts.total}`, intent: { kind: 'cFleet', what: 'trucks' } },
          { label: 'Drivers', hint: `${freeDrivers}/${d.drivers.length}`, intent: { kind: 'cFleet', what: 'drivers' } },
        ],
        links: [
          { label: 'Availability by date', href: '/carrier/fleet/availability', primary: true },
          { label: 'Open Carrier management', href: '/carrier/fleet' },
        ],
        nav: [CARRIER_MENU_NAV],
      },
    };
  }
  const nav = [back('Fleet availability', { kind: 'cFleet' }), CARRIER_MENU_NAV];
  if (what === 'trucks') {
    const { trucks } = await api<{ trucks: Truck[] }>('/carrier/trucks');
    return {
      content: trucks.length ? `Here are your ${trucks.length} trucks.` : 'You haven’t added any trucks yet. You can add them in Carrier management.',
      guide: {
        options: [{ label: 'Drivers', intent: { kind: 'cFleet', what: 'drivers' } }, ...(trucks.length ? [] : [VIEW_ALL, ASK])],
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
    content: drivers.length ? `Here are your ${drivers.length} drivers.` : 'You haven’t added any drivers yet. You can add them in Carrier management.',
    guide: {
      options: [{ label: 'Trucks', intent: { kind: 'cFleet', what: 'trucks' } }, ...(drivers.length ? [] : [VIEW_ALL, ASK])],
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
    content: queried
      ? `${queried} invoice${queried === 1 ? ' has' : 's have'} been queried by the shipper. What would you like to look at?`
      : 'Sure. What would you like to look at?',
    guide: {
      options: [
        // The group with something waiting comes first.
        ...(queried || !of('unbilled').length ? ['invoiced', 'unbilled'] : ['unbilled', 'invoiced']).map((g) =>
          g === 'unbilled'
            ? { label: 'To invoice', hint: String(of('unbilled').length), intent: { kind: 'cLoads', view: 'unbilled', label: 'To invoice' } as GuideIntent }
            : { label: 'Invoiced, awaiting payment', hint: String(of('invoiced').length), intent: { kind: 'cLoads', view: 'invoiced', label: 'Invoiced' } as GuideIntent },
        ),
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
      content: 'Nothing is waiting for your approval right now.',
      guide: {
        options: [{ label: 'Billing and payments', intent: { kind: 'cBilling' } }, ...nextSteps(user)],
        links: [{ label: 'Open Approvals', href: '/carrier/approvals' }],
        nav,
      },
    };
  const invoices = res.items.filter((a) => a.kind !== 'DRIVER_ADVANCE');
  return {
    content: `${res.count} ${res.count === 1 ? 'item is' : 'items are'} waiting for your approval. I can help with invoices here. Driver advances are on the Approvals page.`,
    guide: {
      records: res.items.slice(0, GUIDE_LIST_LIMIT).map((a) => ({
        id: a.id,
        title: `${a.kindLabel} · ${a.ref}`,
        subtitle: a.summary,
        meta: a.reason || undefined,
        ...(a.tripId ? { intent: { kind: 'cLoad', id: a.tripId } as GuideIntent } : {}),
      })),
      options: owner
        ? invoices
            .slice(0, 3)
            .flatMap((a) => [prep(`Approve invoice ${a.ref}`, 'APPROVE_CARRIER_INVOICE', { number: a.ref })])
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
    content: 'Here’s how your shipments are doing right now.',
    guide: {
      detail: { title: 'Performance', lines },
      options: [
        ...(a.delayed + a.atRisk > 0
          ? [
              {
                label: 'Shipments on the road',
                intent: { kind: 'cLoads', view: 'transit', label: 'In transit' } as GuideIntent,
              },
            ]
          : []),
        { label: 'Needs action', intent: { kind: 'cLoads', view: 'action', label: 'Needs action' } },
        AVAILABLE,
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
    case 'cFix':
      return 'Getting the shipment…';
    case 'docs':
      return 'Getting the documents…';
    case 'cAssign':
      return 'Checking your trucks and drivers…';
    case 'nAccept':
      return 'Accepting…';
    case 'nAssign':
    case 'nAssignStep':
      return 'Assigning…';
    case 'nInvite':
      return 'Making the link…';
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
      return { content: 'What would you like to do?', guide: { options: carrierMenu(user) } };
    case 'cShipments':
      return shipmentsMenu();
    case 'cLoads':
      return loadList(intent, user);
    case 'cSearch':
      return search(intent.q, user);
    case 'cLoad':
      return loadDetail(intent.id, user);
    case 'docs':
      return carrierDocsStep(intent, can(user, CARRIER_CAN.bill));
    case 'cAssign':
      return assign(intent, user);
    case 'cForm':
      return actionForm(intent, user);
    case 'cFix':
      return fixStep(intent, user);
    case 'nAccept':
      return acceptNow(intent.id, user);
    case 'nAssignStep':
      return assignStepFor(intent.id, user);
    case 'nAssign':
      return assignNow(intent, user);
    case 'nInvite':
      return inviteNow(intent);
    case 'nLater':
      return laterReply();
    case 'cAdvances':
      return advances(intent.id, user);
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
