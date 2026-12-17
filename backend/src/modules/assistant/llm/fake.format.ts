import { inr } from '../../../utils/format.utils';

/** Plain-language trip statuses for the fake model's replies (local demos and tests only). */
const STATUS_LABEL: Record<string, string> = {
  REQUEST_RECEIVED: 'Request received',
  BOOKED: 'Booked',
  QUOTES_REQUESTED: 'Waiting for quotes',
  QUOTES_RECEIVED: 'Quotes received',
  AWARDED: 'Awarded to a carrier',
  SOURCING_TRUCK: 'Carrier is arranging a truck',
  TRUCK_CONFIRMED: 'Truck confirmed',
  CLEARED: 'Cleared for pickup',
  READY_FOR_PICKUP: 'Ready for pickup',
  IN_TRANSIT: 'On the road',
  DELIVERED: 'Delivered',
  POD_RECEIVED: 'Proof of delivery received',
  INVOICED: 'Invoiced',
  CLOSED: 'Closed',
  ON_HOLD: 'On hold',
  CANCELLED: 'Cancelled',
};

const MAX_ITEMS = 5;
type Obj = Record<string, unknown>;

const status = (s: unknown) => STATUS_LABEL[String(s)] ?? String(s ?? '');
const route = (r: unknown) => String(r ?? '').replace(' to ', ' → ');
const has = (v: unknown) => v !== null && v !== undefined && v !== '';
const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

function date(v: unknown): string {
  const d = new Date(String(v));
  if (Number.isNaN(d.getTime())) return String(v);
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
}

function bullets(lines: string[], total: number): string[] {
  const out = lines.slice(0, MAX_ITEMS).map((l) => `• ${l}`);
  if (total > MAX_ITEMS) out.push(`…and ${total - MAX_ITEMS} more.`);
  return out;
}

const list = (head: string, lines: string[], total: number) => [head, ...bullets(lines, total)].join('\n');

function tripReply(t: Obj): string {
  const lines = [`${t.number} · ${route(t.route)}`, `Status: ${status(t.status)}`];
  const load = [
    t.material,
    has(t.weightTonnes) ? `${t.weightTonnes} t` : null,
    has(t.truckType) ? `${t.truckType} truck` : null,
  ];
  lines.push(`Load: ${load.filter(has).join(', ')}`);
  if (has(t.pickupDate)) lines.push(`Pickup: ${date(t.pickupDate)}`);
  if (has(t.carrier)) lines.push(`Carrier: ${t.carrier}`);
  if (has(t.truckNumber)) lines.push(`Truck: ${t.truckNumber}`);
  if (has(t.eta)) lines.push(`ETA: ${date(t.eta)}`);
  if (has(t.lastLocation)) lines.push(`Last location: ${t.lastLocation}`);
  if (has(t.nextStep)) lines.push(`Next step: ${t.nextStep}`);
  return lines.join('\n');
}

function bookingReply(data: Obj): string {
  if (data.prepared === true) {
    const lines = ((data.summary as Obj[]) ?? []).map((l) => `${l.label}: ${l.value}`);
    return ['Booking ready. Check the card and press Confirm.', ...lines.map((l) => `• ${l}`)].join('\n');
  }
  const problems = (data.problems as Obj[]) ?? [];
  if (problems.length) {
    const lines = problems.map((p) => {
      const options = ((p.options as Obj[]) ?? []).map((o) => `${o.name} (${o.city})`).join(', ');
      return `${p.problem}${options ? ` Options: ${options}` : ''}`;
    });
    return ['I need a bit more:', ...lines.map((l) => `• ${l}`)].join('\n');
  }
  const fields = Object.entries((data.fields as Obj) ?? {}).map(([k, m]) => `${k}: ${m}`);
  return [
    "I couldn't prepare the booking:",
    ...(fields.length ? fields : [String(data.error)]).map((l) => `• ${l}`),
  ].join('\n');
}

/** Any other action's prepare_ tool: the card is ready, or what the user must fix or know. */
function actionReply(data: Obj): string {
  if (data.prepared === true) {
    const lines = ((data.summary as Obj[]) ?? []).map((l) => `${l.label}: ${l.value}`);
    return ['Ready. Check the card and press the confirm button.', ...lines.map((l) => `• ${l}`)].join('\n');
  }
  const problems = (data.problems as Obj[]) ?? [];
  if (problems.length) {
    const lines = problems.map((p) => {
      const options = ((p.options as Obj[]) ?? [])
        .map((o) => `${o.reference ?? o.name} ${o.summary ?? ''}`.trim())
        .join('; ');
      return `${p.problem}${options ? ` Options: ${options}` : ''}`;
    });
    return ['I need a bit more:', ...lines.map((l) => `• ${l}`)].join('\n');
  }
  const fields = Object.entries((data.fields as Obj) ?? {}).map(([k, m]) => `${k}: ${m}`);
  return ["I couldn't prepare that:", ...(fields.length ? fields : [String(data.error)]).map((l) => `• ${l}`)].join(
    '\n',
  );
}

/** Turns a tool's JSON result into a short readable reply. `number` is the trip number the user asked about. */
export function formatToolReply(toolName: string, content: string, number: string): string {
  let data: Obj;
  try {
    data = JSON.parse(content) as Obj;
  } catch {
    return "Sorry, I couldn't get that: the lookup returned something unreadable.";
  }
  if (toolName === 'prepare_booking') return bookingReply(data);
  if (toolName.startsWith('prepare_')) return actionReply(data);
  if (has(data.error)) {
    if (/not found|^No trip/i.test(String(data.error)) && number) return `No trip ${number} found in your company.`;
    return `Sorry, I couldn't get that: ${data.error}`;
  }
  switch (toolName) {
    case 'get_trip':
      return tripReply(data);
    case 'list_addresses': {
      const items = (data.addresses as Obj[]) ?? [];
      const n = Number(data.total ?? items.length);
      if (n === 0) return 'No saved addresses found.';
      const lines = items.map((a) => `${a.name} · ${a.city}${has(a.type) ? ` (${a.type})` : ''}`);
      return list(`${n} saved ${plural(n, 'address', 'addresses')}:`, lines, n);
    }
    case 'get_invoice': {
      const inv = data.invoice as Obj | null;
      if (!inv) return `No invoice yet for ${data.trip ?? number}.`;
      return [
        `Invoice ${inv.number} on ${data.trip}: ${inv.status}`,
        `Total: ${inr(Number(inv.total))}`,
        ...((inv.checks as Obj[]) ?? []).map((c) => `• ${c.check}: ${c.ok ? 'ok' : c.detail}`),
      ].join('\n');
    }
    case 'list_claims': {
      const items = (data.claims as Obj[]) ?? [];
      if (!items.length) return `No claims on ${data.trip ?? number}.`;
      const lines = items.map((c) => `${c.number} — ${inr(Number(c.amount))} · ${c.status}`);
      return list(`${items.length} ${plural(items.length, 'claim', 'claims')} on ${data.trip}:`, lines, items.length);
    }
    case 'list_approvals': {
      const items = (data.approvals as Obj[]) ?? [];
      const n = Number(data.count ?? items.length);
      if (n === 0) return 'Nothing is waiting for your approval.';
      const lines = items.map((a) => `${a.kind} — ${a.trip}: ${a.summary}`);
      return list(`${n} ${plural(n, 'approval waiting', 'approvals waiting')} for you:`, lines, n);
    }
    case 'search_trips': {
      const items = (data.trips as Obj[]) ?? [];
      const n = Number(data.total ?? items.length);
      if (n === 0) return 'No trips found.';
      const lines = items.map((t) => `${t.number} · ${route(t.route)} — ${status(t.status)}`);
      return list(`${n} ${plural(n, 'trip', 'trips')} found:`, lines, n);
    }
    case 'list_quotes': {
      const items = (data.offers as Obj[]) ?? [];
      const n = items.length;
      if (n === 0) return `No quotes yet for ${data.trip ?? number}.`;
      const lines = items.map(
        (q) =>
          `${q.carrier} — ${has(q.amount) ? inr(Number(q.amount)) : 'no price yet'}${has(q.status) ? ` · ${q.status}` : ''}`,
      );
      return list(`${n} ${plural(n, 'quote', 'quotes')} for ${data.trip ?? number}:`, lines, n);
    }
    case 'recommend_truck':
      return data.suitable === false
        ? String(data.reason)
        : `Recommended: ${(data.primary as Obj).label} — ${data.reason}`;
    case 'recent_bookings': {
      const items = (data.suggestions as Obj[]) ?? [];
      if (!items.length) return 'No recent bookings to repeat.';
      const lines = items.map(
        (s) => `${s.pickup} to ${s.drop}, ${s.material}, ${s.weightTonnes} t, ${s.truckType}${(s.warnings as string[]).length ? ` (${(s.warnings as string[]).join(' ')})` : ''}`,
      );
      return list(`${items.length} recent ${plural(items.length, 'booking', 'bookings')}:`, lines, items.length);
    }
    default:
      return "Sorry, I couldn't get that: unknown lookup.";
  }
}
