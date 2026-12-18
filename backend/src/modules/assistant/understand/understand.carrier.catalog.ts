/**
 * The carrier's side of the understanding layer: what the carrier chat can do (intents), what it cannot (limits),
 * the app's real rules (knowledge) and the rules fallback (classify). Only features that exist are listed.
 */
import type { ConversationContext, Entities, EntityKey, IntentSpec } from './understand.types';

const spec = (
  name: string,
  description: string,
  examples: string[],
  slots: EntityKey[],
  consequential = false,
): IntentSpec => ({ name, description, examples, slots, required: [], consequential });

const FILTERS: EntityKey[] = ['pickup', 'drop', 'date', 'truckType'];
const TARGET: EntityKey[] = ['shipmentNumber', 'reference'];

export const CARRIER_INTENTS: IntentSpec[] = [
  spec(
    'find_requests',
    'New shipment offers waiting for the carrier to answer, optionally by route, date or truck type, or only those the free trucks can take.',
    ['Show new booking requests', 'Any requests from Pune to Chennai tomorrow?', 'Which requests suit my trucks?'],
    [...FILTERS, 'note'],
  ),
  spec(
    'view_shipment',
    'Details of one shipment: route, offered rate, status, truck and driver, delivery document (POD).',
    ['What is the offered rate for SH-1042?', 'Show details before accepting', 'Is the delivery document submitted?'],
    [...TARGET],
  ),
  spec('accept_request', 'Accept an offered shipment at its contract rate (prepares the card).', ['Accept SH-1042', 'I want to accept this shipment'], [...TARGET, ...FILTERS], true),
  spec(
    'decline_request',
    'Pass on an offered shipment; a reason is needed.',
    ['Decline SH-1042, no trucks free', 'Pass on this one'],
    [...TARGET, ...FILTERS, 'note'],
    true,
  ),
  spec(
    'assign_truck',
    'Assign or change the truck and driver of a won shipment, or list who is free.',
    ['Assign KL08AB1234 with Ramesh to SH-1042', 'Who is available to drive this trip?', 'Change the assigned vehicle'],
    [...TARGET, 'truckNumber', 'driverName'],
    true,
  ),
  spec(
    'list_trips',
    'The carrier’s own shipments in progress: active, reached pickup, in transit, delayed or at risk.',
    ['Show my active trips', 'Which trips are delayed?', 'Trips in transit'],
    ['status', ...FILTERS],
  ),
  spec(
    'update_trip_status',
    'Record a trip step: reached pickup, loaded, location update, reached drop, delivered.',
    ['Reached pickup for SH-1042', 'Truck is at Nagpur', 'Delivered'],
    [...TARGET, 'status', 'value', 'note'],
    true,
  ),
  spec('pending_documents', 'Delivered shipments still waiting for the signed delivery document (POD).', ['Which PODs are pending?', 'What documents are pending?'], []),
  spec('upload_pod', 'Upload the signed POD for a delivered shipment (needs the photo and the LR number).', ['Upload POD for SH-1042'], [...TARGET, 'lrNumber'], true),
  spec(
    'report_problem',
    'Report a problem on a shipment on the road: BREAKDOWN, ACCIDENT, DELAY or OTHER.',
    ['My truck has broken down', 'Report an accident on SH-1042', 'Running 3 hours late, heavy traffic'],
    [...TARGET, 'problemKind', 'note'],
    true,
  ),
  spec('list_problems', 'Shipments on hold with an unresolved problem.', ['Show unresolved exceptions', 'Any open problems?'], []),
  spec('view_fleet', 'Trucks and drivers with their status.', ['Show my trucks', 'Which drivers are free?'], ['note']),
  spec('view_billing', 'Billing: shipments to invoice, invoiced and unpaid.', ['What is ready to invoice?', 'Show billing'], []),
  spec('send_invoice', 'Prepare the invoice for a shipment whose POD was accepted (the app computes the amount).', ['Send invoice for SH-1042'], [...TARGET], true),
  spec('view_approvals', 'Invoices waiting for the owner’s approval.', ['Any approvals pending?'], []),
  spec('view_performance', 'How the shipments are doing: on track, at risk, delayed, unbilled.', ['How am I doing?', 'Show performance'], []),
];

export const CARRIER_CAPABILITIES =
  'I can show new shipment offers and accept or decline them, assign a truck and driver, record trip steps (reached pickup, loaded, location, reached drop, delivered), report problems, upload the POD, send invoices, and show your fleet, billing, approvals and performance. Anything that changes a shipment is shown as a card first and only happens when you press its button.';

export const CARRIER_LIMITS = [
  'Quoting a price on a broadcast request: open the request on the Shipments screen and enter your quote there.',
  'Issuing or printing an LR: open the shipment page.',
  'Changing trucks, drivers or their papers: use the Fleet screen.',
  'Changing contract rates: use the Rates screen.',
  'Editing the company profile or users: use the Profile screen.',
  'Driver advances and trip expenses: not available in the chat; open the shipment page.',
  'Reports: not available yet.',
];

export const CARRIER_KNOWLEDGE: Record<string, { question: string; answer: string }> = {
  contract_rate: {
    question: 'How is the rate decided?',
    answer: 'You accept at your contract rate; the chat cannot change it. If a request is a broadcast without a contract rate, you quote on the shipment page.',
  },
  first_to_accept: {
    question: 'What happens if I accept an offer?',
    answer: 'The first carrier to accept a contract offer wins the shipment, and other carriers may have the same offer. If you pass or the time runs out, you lose this offer.',
  },
  status_order: {
    question: 'In what order are trip steps recorded?',
    answer: 'Reached pickup, then loaded (the truck is on the road, with an ETA), then location updates, reached drop, and delivered with the units received. A step out of order is refused.',
  },
  papers_block: {
    question: 'Why can’t I assign a truck?',
    answer: 'Expired or missing papers on the truck or driver block an assignment. Fix them on the Fleet screen, or ask the owner to override on the shipment page.',
  },
  pod: {
    question: 'What does the POD need?',
    answer: 'The photo of the signed copy and the LR number printed on it. If the LR number does not match the issued LR, the shipper reviews it.',
  },
  invoice_amount: {
    question: 'How is the invoice amount decided?',
    answer: 'The app computes it: the contract rate, plus detention, minus accepted claims. You cannot type another amount; only the detention charge can be given.',
  },
  roles: {
    question: 'Who can do what?',
    answer: 'The owner or traffic manager answers offers, assigns trucks and records steps, problems and the POD. The owner or accounts send invoices. Only the owner decides invoice approvals.',
  },
  status_meaning: {
    question: 'What do the statuses mean?',
    answer: 'New offer: waiting for your answer. Won: assign a truck. Truck assigned: issue the LR. Ready for pickup, In transit, On hold (a problem), Delivered (upload the POD), POD received (invoice), Invoiced, Closed.',
  },
};

const has = (t: string, re: RegExp) => re.test(t);

/** Rules fallback: the role intent for the text, or null. Entities were extracted by the shared rules. */
export function classifyCarrier(text: string, e: Entities, ctx: ConversationContext): string | null {
  const t = text.toLowerCase();
  const hasTarget = !!(e.shipmentNumber || ctx.focus || e.reference);
  const asks = has(t, /^(show|list|which|what|any|how many|are there|do i have|view)\b/);

  if (has(t, /\b(un)?resolved\b.*\b(exception|problem)s?\b|\b(open|pending)\s+(exception|problem)s?\b|\bany (open )?problems?\b|\bon hold\b/)) return 'list_problems';
  if (has(t, /\b(broke ?down|breakdown|broken down|accident|puncture|report (a |the )?(problem|issue|delay))\b/)) return 'report_problem';
  if (has(t, /\b(running|going to be|will be)\b.*\blate\b|\bdelayed because\b/) && !asks) return 'report_problem';
  if (has(t, /\bupload\b.*\b(pod|proof|document|lr)\b|\bsubmit\b.*\bpod\b/)) return 'upload_pod';
  if (has(t, /\b(send|raise|create|generate)\b.*\binvoice\b/)) return 'send_invoice';
  if (has(t, /\b(who|which driver|which truck)\b.*\b(available|free|drive|can)\b|\bassign\b|\ballot\b|\bchange\b.*\b(truck|vehicle|driver)\b/)) return 'assign_truck';
  if (has(t, /\b(decline|reject|pass on|not interested|can'?t take)\b|^pass\b/)) return 'decline_request';
  if (has(t, /\baccept\b|\btake (this|it)\b|\bi want (this|it)\b/)) return 'accept_request';
  if (has(t, /\b(submitted|uploaded)\b/) && hasTarget) return 'view_shipment';
  if (has(t, /\b(pods?|documents?|proof)\b.*\b(pending|missing|due|not (uploaded|submitted))\b|\bpending\b.*\b(pods?|documents?)\b/)) return 'pending_documents';
  if (has(t, /\bapprovals?\b/)) return 'view_approvals';
  if (has(t, /\b(performance|how am i doing|on[- ]time)\b/)) return 'view_performance';
  if (has(t, /\b(billing|to invoice|ready to invoice|unpaid|invoices?)\b/)) return 'view_billing';
  if (has(t, /\b(reached|arrived at)\b.*\b(pickup|loading|drop|destination|delivery)\b|\bloaded\b|\btruck (is )?(at|in|near)\b|\b(mark|update)\b.*\b(delivered|status|location)\b|^delivered\b|\bi('| a)?ve delivered\b/) && !asks) return 'update_trip_status';
  if (has(t, /\b(delayed|late|at risk|in transit|on the road|active|ongoing|reached pickup|running)\b.*\b(trips?|shipments?|loads?)\b|\bmy (trips|shipments)\b|\b(trips?|shipments?)\b.*\b(delayed|late|at risk|in transit|active)\b/)) return 'list_trips';
  if (has(t, /\b(new|open|available|suitable)\b.*\b(requests?|bookings?|offers?|shipments?|loads?)\b|\b(requests?|bookings?|offers?)\b|\bsuit(s|able)?\b.*\btrucks?\b/)) return 'find_requests';
  if (has(t, /\b(fleet|trucks?|drivers?|vehicles?)\b/)) return 'view_fleet';
  if (e.shipmentNumber || has(t, /\b(details?|offered rate|rate|status of|where is)\b/)) return hasTarget || e.shipmentNumber ? 'view_shipment' : null;
  return null;
}
