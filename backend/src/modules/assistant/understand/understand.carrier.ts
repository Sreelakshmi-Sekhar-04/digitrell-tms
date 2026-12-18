/**
 * Carrier handler of the natural-language layer. The core extracts and validates entities; this file resolves them
 * against the signed-in carrier's own records (same services as the carrier screens and tools), retrieves real
 * records, or PREPARES an existing carrier action card. It never executes anything and never saves messages.
 */
import { prisma } from '../../../lib/prisma';
import { formatTruckNumber } from '../../../utils/carrier.utils';
import { inr } from '../../../utils/format.utils';
import { pendingInvoiceApprovals } from '../../carrier/execution/invoice.service';
import { listDrivers } from '../../carrier/fleet/driver.service';
import { listTrucks } from '../../carrier/fleet/truck.service';
import { freeTrucks, getLoadDetail } from '../../carrier/loads/load.service';
import { ROLE } from '../actions/carrier/carrier.shared';
import {
  CARRIER_CAPABILITIES,
  CARRIER_INTENTS,
  CARRIER_KNOWLEDGE,
  CARRIER_LIMITS,
  classifyCarrier,
} from './understand.carrier.catalog';
import {
  NOT_FOUND,
  PAGE,
  applyFilters,
  hasFilter,
  listDecision,
  myRows,
  nextContext,
  pendingFor,
  plural,
  prepareCard,
  rowByNumber,
  toRecord,
  type Row,
} from './understand.carrier.data';
import type { Decision, Entities, FlowRun, RoleHandler, TurnInput, UnderstandOption, Understanding } from './understand.types';

type Step = 'reached_pickup' | 'loaded' | 'location' | 'reached_drop' | 'delivered';
const STEP_EVENT: Partial<Record<Step, string>> = {
  reached_pickup: 'REACHED_PICKUP',
  location: 'LOCATION',
  reached_drop: 'REACHED_DROP',
};
const STEP_PANELS: Record<Step, string[]> = {
  reached_pickup: ['ready'],
  loaded: ['ready'],
  location: ['transit'],
  reached_drop: ['transit'],
  delivered: ['transit'],
};
const ON_ROAD_PANELS = ['won', 'assigned', 'ready', 'transit', 'hold'];

const ALL_SHIPMENTS: UnderstandOption = {
  label: 'See all shipments',
  run: { kind: 'cLoads', view: 'all', label: 'All shipments' },
};

const norm = (v: string | null | undefined) => (v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const said = (e: Entities, m: string) => `${e.status ?? ''} ${m}`.toLowerCase();
const open = (id: string, form: Extract<FlowRun, { kind: 'cForm' }>['form']): FlowRun => ({ kind: 'cForm', id, form });

function stepOf(e: Entities, message: string): Step | null {
  const key = (e.status ?? '').toLowerCase().replace(/[^a-z]+/g, '_');
  if (['reached_pickup', 'loaded', 'location', 'reached_drop', 'delivered'].includes(key)) return key as Step;
  const t = said(e, message);
  if (/reached.*(drop|destination|delivery)|arrived at (the )?(drop|destination)/.test(t)) return 'reached_drop';
  if (/reached.*(pickup|loading)|arrived at (the )?pickup/.test(t)) return 'reached_pickup';
  if (/delivered/.test(t)) return 'delivered';
  if (/\bloaded\b/.test(t)) return 'loaded';
  if (/\b(at|in|near)\b|location/.test(t)) return 'location';
  return null;
}

function kindOf(e: Entities, message: string): string | null {
  const k = (e.problemKind ?? '').toUpperCase();
  if (['BREAKDOWN', 'ACCIDENT', 'DELAY', 'OTHER'].includes(k)) return k;
  const t = message.toLowerCase();
  if (/accident|crash|collision/.test(t)) return 'ACCIDENT';
  if (/broke|broken|breakdown|puncture|engine/.test(t)) return 'BREAKDOWN';
  if (/delay|late|traffic|jam/.test(t)) return 'DELAY';
  return null;
}

const clean = (v: string, n: number) =>
  // eslint-disable-next-line no-control-regex
  v.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, n);

/** The shipment this turn is about, or the decision that asks / explains. */
async function pick(
  turn: TurnInput,
  intent: string,
  e: Entities,
  rows: Row[],
  panels: string[] | null,
  none: string,
  noneOption?: UnderstandOption,
): Promise<Row | Decision> {
  const fits = (r: Row) => !panels || panels.includes(r.s.panel);
  if (e.shipmentNumber) {
    const r = await rowByNumber(turn.ctx.companyId, rows, e.shipmentNumber);
    if (!r) return { next: 'answer', reply: NOT_FOUND(e.shipmentNumber), options: [ALL_SHIPMENTS], context: nextContext(turn, intent, { focus: undefined }) };
    return r;
  }
  const focus = turn.context.focus?.number;
  const f = focus ? rows.find((r) => r.s.number === focus) : undefined;
  if (f && fits(f)) return f;
  const pool = applyFilters(rows.filter((r) => fits(r) && (panels || r.s.group !== 'closed')), e);
  if (pool.length === 1) return pool[0];
  if (pool.length === 0)
    return { next: 'answer', reply: none, options: noneOption ? [noneOption] : [ALL_SHIPMENTS], context: nextContext(turn, intent) };
  return {
    next: 'clarify',
    reply: 'Which shipment?',
    records: pool.slice(0, PAGE).map(toRecord),
    ambiguous: true,
    context: nextContext(turn, intent, { pending: pendingFor(intent, e, ['shipmentNumber']) }),
  };
}

const isDecision = (x: Row | Decision): x is Decision => 'next' in x;

async function findRequests(turn: TurnInput, e: Entities, offset: number): Promise<Decision> {
  const rows = await myRows(turn.ctx.companyId);
  let offers = applyFilters(
    rows.filter((r) => r.s.panel === 'offer'),
    e,
  );
  const suitable = /suit|my trucks?|free trucks?|can i take/.test(`${e.note ?? ''} ${turn.message}`.toLowerCase());
  if (suitable) {
    const keep: Row[] = [];
    for (const r of offers) {
      const free = await freeTrucks(turn.ctx.companyId, r.s.truckType, r.s.pickupDate ? new Date(r.s.pickupDate) : null);
      if (free.length) keep.push(r);
    }
    offers = keep;
  }
  if (!offers.length)
    return {
      next: 'answer',
      reply: hasFilter(e) || suitable ? 'No new requests match that right now.' : 'No new shipments are waiting for your answer right now.',
      options: hasFilter(e) || suitable ? [{ label: 'Show all new requests', say: 'show new requests' }] : [],
      context: nextContext(turn, 'find_requests'),
    };
  const header = `${plural(offers.length, 'new request')}${suitable ? ' your free trucks can take' : ''}.`;
  if (!hasFilter(e) && !suitable && offset === 0)
    return {
      next: 'retrieve',
      reply: `${plural(offers.length, 'new shipment')} waiting for your answer.`,
      run: { kind: 'cLoads', view: 'offers', label: 'Available shipments' },
      context: nextContext(turn, 'find_requests'),
    };
  return listDecision(turn, 'find_requests', e, offers, offset, header);
}

async function viewShipment(turn: TurnInput, e: Entities): Promise<Decision> {
  const rows = await myRows(turn.ctx.companyId);
  const r = await pick(turn, 'view_shipment', e, rows, null, 'You have no shipments in progress.');
  if (isDecision(r)) return r;
  const l = (await getLoadDetail(turn.ctx.companyId, r.s.id)).load;
  const ex = l.execution;
  const offer = l.offer as { respondBy: Date | null; freeTrucks: string[]; contractRate: number | null } | null;
  const t = turn.message.toLowerCase();
  const route = `${l.origin ?? '?'} to ${l.destination ?? '?'}`;
  let reply: string;
  if (/\brate|price|amount|offered|pay\b/.test(t))
    reply = l.amount != null ? `${l.number} is offered at ${inr(l.amount)}${offer?.contractRate != null ? ' (your contract rate)' : ''}.` : `${l.number} has no rate shown yet.`;
  else if (/\bpod\b|document|proof/.test(t))
    reply = ex?.pod
      ? ex.pod.accepted
        ? `The POD for ${l.number} was uploaded and accepted.`
        : ex.pod.uploaded
          ? `The POD for ${l.number} is uploaded; the shipper is reviewing it.`
          : `The POD for ${l.number} is not uploaded yet.`
      : `${l.number} has no POD yet (${l.label}).`;
  else if (/driver|truck|vehicle/.test(t))
    reply = ex?.truckNumber ? `${l.number} has truck ${ex.truckNumber} with driver ${ex.driverName ?? 'not set'}.` : `No truck or driver is assigned to ${l.number} yet.`;
  else {
    const bits = [`${l.number}: ${route}`, l.label, l.pickupDate ? `pickup ${l.pickupDate}` : '', l.truckType ?? '', l.weightTonnes != null ? `${l.weightTonnes} t` : '', l.amount != null ? inr(l.amount) : ''];
    reply = `${bits.filter(Boolean).join(', ')}. Next: ${l.nextStep}.`;
    if (offer?.freeTrucks) reply += ` You have ${plural(offer.freeTrucks.length, 'free truck')} of this type.`;
  }
  const options: UnderstandOption[] =
    r.s.panel === 'offer'
      ? [{ label: 'Accept it', say: `Accept ${l.number}` }, { label: 'Decline it', say: `Decline ${l.number}` }]
      : r.s.panel === 'won' || r.s.panel === 'assigned'
        ? [{ label: 'Assign truck', say: `Assign a truck to ${l.number}` }]
        : [];
  return {
    next: 'retrieve',
    reply,
    records: [toRecord(r)],
    options,
    context: nextContext(turn, 'view_shipment', { focus: { number: l.number } }),
  };
}

async function respondOffer(turn: TurnInput, e: Entities, decline: boolean): Promise<Decision> {
  const intent = decline ? 'decline_request' : 'accept_request';
  const rows = await myRows(turn.ctx.companyId);
  const r = await pick(turn, intent, e, rows, ['offer'], 'No new shipments are waiting for your answer right now.');
  if (isDecision(r)) return r;
  if (!decline) return prepareCard(turn, intent, 'ACCEPT_OFFER', { number: r.s.number }, r.s.number);
  const reason = clean(e.note ?? '', 200);
  if (!reason)
    return {
      next: 'workflow',
      reply: `A reason is needed to pass on ${r.s.number}. Please fill it in.`,
      run: open(r.s.id, 'decline'),
      context: nextContext(turn, intent, { focus: { number: r.s.number } }),
    };
  return prepareCard(turn, intent, 'DECLINE_OFFER', { number: r.s.number, reason }, r.s.number);
}

async function assign(turn: TurnInput, e: Entities): Promise<Decision> {
  const cid = turn.ctx.companyId;
  const rows = await myRows(cid);
  const r = await pick(turn, 'assign_truck', e, rows, ['won', 'assigned'], 'No shipments are waiting for a truck right now.');
  if (isDecision(r)) return r;
  const focus = { focus: { number: r.s.number } };
  const flow = (truck?: string): FlowRun => ({ kind: 'cAssign', id: r.s.id, ...(truck ? { truck } : {}) });
  const [trucks, drivers] = await Promise.all([
    prisma.truck.findMany({ where: { carrierId: cid, isActive: true }, orderBy: { number: 'asc' } }),
    prisma.driver.findMany({ where: { carrierId: cid, isActive: true }, orderBy: { name: 'asc' } }),
  ]);
  const wantT = norm(e.truckNumber);
  const truck = wantT ? (trucks.find((t) => norm(t.number) === wantT) ?? trucks.filter((t) => norm(t.number).endsWith(wantT))[0]) : undefined;
  const wantD = norm(e.driverName);
  const exactD = drivers.filter((d) => norm(d.name) === wantD);
  const nameD = wantD ? (exactD.length ? exactD : drivers.filter((d) => norm(d.name).includes(wantD))) : [];

  if (!e.truckNumber && !e.driverName) {
    const [fleet, people] = await Promise.all([listTrucks(cid, false), listDrivers(cid, turn.ctx.user.id, false)]);
    const freeD = people.filter((d) => d.status === 'FREE').slice(0, 5).map((d) => d.name);
    const freeT = fleet.trucks
      .filter((t) => (t.status === 'READY' || t.status === 'EXPIRING') && (!r.s.truckType || t.truckType === r.s.truckType))
      .slice(0, 5)
      .map((t) => t.number);
    const reply =
      `For ${r.s.number}${r.s.truckType ? ` (${r.s.truckType})` : ''}: ` +
      `${freeD.length ? `free drivers ${freeD.join(', ')}` : 'no driver is free'}; ` +
      `${freeT.length ? `trucks ready ${freeT.join(', ')}` : 'no matching truck is ready'}.`;
    return { next: 'workflow', reply, run: flow(), context: nextContext(turn, 'assign_truck', focus) };
  }
  if (e.truckNumber && !truck)
    return { next: 'workflow', reply: `I can't find truck ${e.truckNumber} in your fleet. Pick one from the list.`, run: flow(), context: nextContext(turn, 'assign_truck', focus) };
  if (e.driverName && nameD.length === 0)
    return { next: 'workflow', reply: `I can't find a driver called ${e.driverName} in your team. Pick one from the list.`, run: flow(truck ? formatTruckNumber(truck.number) : undefined), context: nextContext(turn, 'assign_truck', focus) };
  if (nameD.length > 1)
    return {
      next: 'clarify',
      reply: `Which driver: ${nameD.slice(0, 4).map((d) => d.name).join(' or ')}?`,
      options: nameD.slice(0, 2).map((d) => ({ label: d.name, say: d.name })),
      ambiguous: true,
      context: nextContext(turn, 'assign_truck', { ...focus, pending: pendingFor('assign_truck', { ...e, shipmentNumber: r.s.number }, ['driverName']) }),
    };
  if (truck && nameD.length === 1)
    return prepareCard(turn, 'assign_truck', 'ASSIGN_TRUCK', { number: r.s.number, truck: truck.number, driver: nameD[0].name }, r.s.number);
  return {
    next: 'workflow',
    reply: truck ? `Got truck ${formatTruckNumber(truck.number)}. Now pick the driver.` : `Got driver ${nameD[0].name}. Now pick the truck.`,
    run: flow(truck ? formatTruckNumber(truck.number) : undefined),
    context: nextContext(turn, 'assign_truck', focus),
  };
}

async function listTrips(turn: TurnInput, e: Entities, offset: number): Promise<Decision> {
  const rows = applyFilters((await myRows(turn.ctx.companyId)).filter((r) => ON_ROAD_PANELS.includes(r.s.panel)), e);
  const t = said(e, turn.message);
  const key = (e.status ?? '').toLowerCase();
  let pool = rows;
  let label = 'active';
  if (/delay|late/.test(t) || key === 'delayed') (pool = rows.filter((r) => r.health === 'delayed')), (label = 'delayed');
  else if (/risk/.test(t) || key === 'at_risk') (pool = rows.filter((r) => r.health === 'at-risk' || r.health === 'delayed')), (label = 'delayed or at risk');
  else if (/reached pickup|ready for pickup|reached_pickup/.test(t)) (pool = rows.filter((r) => r.s.panel === 'ready')), (label = 'at pickup');
  else if (/transit|on the road/.test(t)) (pool = rows.filter((r) => r.s.panel === 'transit')), (label = 'in transit');
  if (!pool.length)
    return { next: 'answer', reply: `You have no ${label} shipments right now.`, options: [ALL_SHIPMENTS], context: nextContext(turn, 'list_trips') };
  return listDecision(turn, 'list_trips', e, pool, offset, `You have ${plural(pool.length, `${label} shipment`)}.`);
}

async function updateStatus(turn: TurnInput, e: Entities): Promise<Decision> {
  const step = stepOf(e, turn.message);
  const rows = await myRows(turn.ctx.companyId);
  const r = await pick(turn, 'update_trip_status', e, rows, step ? STEP_PANELS[step] : ['ready', 'transit'], 'No shipments are ready for pickup or on the road right now.');
  if (isDecision(r)) return r;
  const n = r.s.number;
  const focus = { focus: { number: n } };
  if (!step) {
    const opts: UnderstandOption[] =
      r.s.panel === 'ready'
        ? [{ label: 'Reached pickup', say: `Reached pickup for ${n}` }, { label: 'Loaded', say: `${n} is loaded` }]
        : [{ label: 'Location update', say: `Location update for ${n}` }, { label: 'Reached drop', say: `Reached drop for ${n}` }];
    return { next: 'clarify', reply: `What is the update for ${n}?`, options: opts, ambiguous: true, context: nextContext(turn, 'update_trip_status', { ...focus, pending: pendingFor('update_trip_status', { ...e, shipmentNumber: n }, ['status']) }) };
  }
  const form = (f: 'loaded' | 'location' | 'delivered', reply: string): Decision => ({ next: 'workflow', reply, run: open(r.s.id, f), context: nextContext(turn, 'update_trip_status', focus) });
  if (step === 'loaded') return form('loaded', `${n} needs an ETA at the drop to go on the road. Please fill it in.`);
  if (step === 'delivered') return form('delivered', `Marking ${n} delivered needs the units received. Please fill it in.`);
  if (step === 'location') {
    const place = clean(e.value ?? e.note ?? /\b(?:at|in|near)\s+([A-Za-z][A-Za-z .]{1,40})/.exec(turn.message)?.[1] ?? '', 80);
    if (!place) return form('location', `Where is the truck now?`);
    return prepareCard(turn, 'update_trip_status', 'ADD_TRIP_EVENT', { number: n, step: 'LOCATION', location: place }, n);
  }
  return prepareCard(turn, 'update_trip_status', 'ADD_TRIP_EVENT', { number: n, step: STEP_EVENT[step]! }, n);
}

async function reportProblem(turn: TurnInput, e: Entities): Promise<Decision> {
  const rows = await myRows(turn.ctx.companyId);
  const r = await pick(turn, 'report_problem', e, rows, ['transit'], 'No shipments are on the road, so there is nothing to report on.');
  if (isDecision(r)) return r;
  const n = r.s.number;
  const kind = kindOf(e, turn.message);
  const description = clean(e.note ?? (turn.message.match(/\bSH-\d+\b/i) ? turn.message.replace(/\bSH-\d+\b/gi, '').trim() : turn.message), 200);
  const focus = { focus: { number: n } };
  if (kind && description.length >= 3) return prepareCard(turn, 'report_problem', 'REPORT_PROBLEM', { number: n, kind, description }, n);
  if (turn.context.pending?.intent === 'report_problem')
    return { next: 'workflow', reply: `Please fill in what happened on ${n}.`, run: open(r.s.id, 'problem'), context: nextContext(turn, 'report_problem', focus) };
  return {
    next: 'clarify',
    reply: kind ? `What happened on ${n}? A few words is enough.` : `What kind of problem on ${n}: breakdown, accident or delay? Add a few words about it.`,
    options: [{ label: 'Use the problem form', run: open(r.s.id, 'problem') }],
    ambiguous: true,
    context: nextContext(turn, 'report_problem', { ...focus, pending: pendingFor('report_problem', { ...e, shipmentNumber: n, ...(kind ? { problemKind: kind } : {}) }, [kind ? 'note' : 'problemKind']) }),
  };
}

const podWaiting = (r: Row) => r.s.panel === 'delivered' && /upload the signed pod/i.test(r.s.nextStep);

async function pendingDocs(turn: TurnInput): Promise<Decision> {
  const rows = (await myRows(turn.ctx.companyId)).filter(podWaiting);
  if (!rows.length) return { next: 'answer', reply: 'No PODs are pending. Every delivered shipment has one uploaded.', context: nextContext(turn, 'pending_documents') };
  const d = listDecision(turn, 'pending_documents', {}, rows, 0, `${plural(rows.length, 'shipment')} still waiting for the signed POD.`);
  if (rows.length === 1) d.options = [{ label: 'Upload POD', say: `Upload POD for ${rows[0].s.number}` }];
  return d;
}

async function uploadPod(turn: TurnInput, e: Entities): Promise<Decision> {
  const rows = await myRows(turn.ctx.companyId);
  const r = await pick(turn, 'upload_pod', e, rows.filter((x) => podWaiting(x) || x.s.number === e.shipmentNumber), ['delivered'], 'No delivered shipments are waiting for a POD.');
  if (isDecision(r)) return r;
  const lr = clean(e.lrNumber ?? '', 30);
  if (lr && turn.ctx.attachments?.length) return prepareCard(turn, 'upload_pod', 'UPLOAD_POD', { number: r.s.number, lrNumber: lr }, r.s.number);
  return {
    next: 'workflow',
    reply: `For ${r.s.number} I need the photo of the signed copy and the LR number printed on it.`,
    run: open(r.s.id, 'pod'),
    context: nextContext(turn, 'upload_pod', { focus: { number: r.s.number } }),
  };
}

async function sendInvoice(turn: TurnInput, e: Entities): Promise<Decision> {
  const rows = await myRows(turn.ctx.companyId);
  const r = await pick(turn, 'send_invoice', e, rows, ['unbilled'], 'No shipments are ready to invoice right now.');
  if (isDecision(r)) return r;
  return prepareCard(turn, 'send_invoice', 'SEND_INVOICE', { number: r.s.number }, r.s.number);
}

async function screen(turn: TurnInput, intent: string, e: Entities): Promise<Decision> {
  const cid = turn.ctx.companyId;
  const ctx = nextContext(turn, intent);
  if (intent === 'list_problems') {
    const hold = (await myRows(cid)).filter((r) => r.s.panel === 'hold');
    if (!hold.length) return { next: 'answer', reply: 'No shipments are on hold, so there are no open problems.', context: ctx };
    return listDecision(turn, intent, e, hold, 0, `${plural(hold.length, 'shipment')} on hold with an open problem.`);
  }
  if (intent === 'view_fleet') {
    const what = /driver/i.test(turn.message) ? 'drivers' : /truck|vehicle/i.test(turn.message) ? 'trucks' : undefined;
    const [fleet, people] = await Promise.all([listTrucks(cid, false), listDrivers(cid, turn.ctx.user.id, false)]);
    const free = people.filter((d) => d.status === 'FREE').length;
    const reply =
      what === 'drivers'
        ? `You have ${plural(people.length, 'driver')}, ${free} free.`
        : what === 'trucks'
          ? `You have ${plural(fleet.counts.total, 'truck')}, ${fleet.counts.ready} ready.`
          : `${plural(fleet.counts.total, 'truck')} (${fleet.counts.ready} ready) and ${plural(people.length, 'driver')} (${free} free).`;
    return { next: 'retrieve', reply, run: { kind: 'cFleet', ...(what ? { what } : {}) }, context: ctx };
  }
  if (intent === 'view_approvals') {
    if (!turn.ctx.user.roles.includes('OWNER')) return { next: 'answer', reply: ROLE.owner.message, context: ctx };
    const n = (await pendingInvoiceApprovals(cid)).length;
    return { next: 'retrieve', reply: n ? `${plural(n, 'invoice')} waiting for your approval.` : 'No invoices are waiting for your approval.', run: { kind: 'cApprovals' }, context: ctx };
  }
  const rows = await myRows(cid);
  if (intent === 'view_billing') {
    const a = rows.filter((r) => r.s.panel === 'unbilled').length;
    const b = rows.filter((r) => r.s.panel === 'invoiced').length;
    return { next: 'retrieve', reply: `${a} to invoice, ${b} invoiced and waiting for payment.`, run: { kind: 'cBilling' }, context: ctx };
  }
  const active = rows.filter((r) => r.health);
  const late = active.filter((r) => r.health === 'delayed').length;
  const risk = active.filter((r) => r.health === 'at-risk').length;
  return { next: 'retrieve', reply: `${plural(active.length, 'active shipment')}: ${active.length - late - risk} on track, ${risk} at risk, ${late} delayed.`, run: { kind: 'cPerformance' }, context: ctx };
}

export const carrierHandler: RoleHandler = {
  role: 'CARRIER',
  intents: CARRIER_INTENTS,
  capabilities: CARRIER_CAPABILITIES,
  limits: CARRIER_LIMITS,
  knowledge: CARRIER_KNOWLEDGE,
  classify: classifyCarrier,

  async decide(turn: TurnInput, u: Understanding): Promise<Decision> {
    let intent = u.intent;
    let e = u.entities;
    let offset = 0;
    const { pending, lastList } = turn.context;
    if (intent === 'confirm' && pending) (intent = pending.intent), (e = { ...pending.entities, ...e });
    if (intent === 'show_more') {
      if (!lastList) return { next: 'answer', reply: 'There is no list to continue. Ask for your shipments or new requests.', context: nextContext(turn, 'show_more') };
      (intent = lastList.intent), (e = lastList.entities), (offset = lastList.offset);
    }
    switch (intent) {
      case 'find_requests': return findRequests(turn, e, offset);
      case 'view_shipment': return viewShipment(turn, e);
      case 'accept_request': return respondOffer(turn, e, false);
      case 'decline_request': return respondOffer(turn, e, true);
      case 'assign_truck': return assign(turn, e);
      case 'list_trips': return listTrips(turn, e, offset);
      case 'update_trip_status': return updateStatus(turn, e);
      case 'pending_documents': return offset ? listDecision(turn, intent, e, (await myRows(turn.ctx.companyId)).filter(podWaiting), offset, 'More shipments waiting for the POD.') : pendingDocs(turn);
      case 'upload_pod': return uploadPod(turn, e);
      case 'report_problem': return reportProblem(turn, e);
      case 'send_invoice': return sendInvoice(turn, e);
      case 'list_problems':
      case 'view_fleet':
      case 'view_billing':
      case 'view_approvals':
      case 'view_performance': return screen(turn, intent, e);
      default: return { next: 'chat', reply: '' };
    }
  },
};
