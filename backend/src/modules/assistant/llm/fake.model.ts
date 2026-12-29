import type { ChatMessage, ChatModel, ChatReply, CompleteOptions, ToolSpec } from './chat-model';

import { formatToolReply } from './fake.format';
import { carrierFakeReply } from './fake.carrier';
import { istToday } from '../../../utils/date.utils';

const TRIP_NUMBER = /\b[A-Z]{2,3}-\d+\b/i;

/**
 * Shipper action routing for tests: "kind: key=value; key=value" calls that action's prepare tool.
 * e.g. "cancel: trip=SH-1; reason=NO_SUITABLE_QUOTE", "pay: trip=SH-1; mode=UPI; reference=UTR123".
 */
const ACTION_TOOL: Record<string, string> = {
  send_again: 'prepare_send_again',
  extend: 'prepare_extend_deadline',
  edit: 'prepare_edit_booking',
  cancel: 'prepare_cancel_trip',
  approve: 'prepare_approve_item',
  reject: 'prepare_reject_item',
  approve_fix: 'prepare_approve_fix',
  reject_fix: 'prepare_reject_fix',
  accept_pod: 'prepare_accept_pod',
  hard_copy: 'prepare_mark_hard_copy',
  claim: 'prepare_raise_claim',
  withdraw_claim: 'prepare_withdraw_claim',
  approve_invoice: 'prepare_approve_invoice',
  query_invoice: 'prepare_query_invoice',
  pay: 'prepare_record_payment',
  award: 'prepare_award_quote',
  broadcast: 'prepare_broadcast_now',
};
const NUMERIC_KEYS = ['hours', 'qty', 'unitValue', 'weightTonnes', 'weight', 'amount', 'quoteWindowHours'];
const ACTION_LINE = new RegExp(`^\s*(${Object.keys(ACTION_TOOL).join('|')})\s*:(.*)$`, 'is');

/** "key=value; key=value" to an object (tests only). */
function parsePairs(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of text.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

/** The form the fake model asks for on "book a truck" (eight required fields, then an optional one). */
const BOOKING_FORM = {
  title: 'Booking details',
  fields: [
    { key: 'pickup', label: 'Pickup', kind: 'choice', source: 'pickupAddress' },
    { key: 'drop', label: 'Drop', kind: 'choice', source: 'dropAddress' },
    { key: 'material', label: 'Material', kind: 'choice', source: 'material' },
    { key: 'pickupAt', label: 'Pickup date and time', kind: 'datetime' },
    { key: 'weight', label: 'Weight', kind: 'number' },
    { key: 'weightUnit', label: 'Weight unit', kind: 'choice', source: 'weightUnit', value: 'tonnes' },
  ],
};
const BOOKING_LABELS: Record<string, string> = {
  pickup: 'pickup',
  drop: 'drop',
  'pickup date': 'pickupDate',
  'pickup date and time': 'pickupAt',
  'pickup date & time': 'pickupAt',
  'pickup at': 'pickupAt',
  'date and time': 'pickupAt',
  'truck type': 'truckType',
  material: 'material',
  packages: 'packageQty',
  unit: 'packageUnit',
  'package unit': 'packageUnit',
  weight: 'weight',
  'weight unit': 'weightUnit',
  'how to find a carrier': 'sourcingMode',
  'contract carriers': 'carriers',
  'quote window': 'quoteWindowHours',
  'carrier response time': 'quoteWindowHours',
  budget: 'budget',
  'reporting time': 'reportingAt',
  'expected delivery': 'expectedDeliveryAt',
  reference: 'reference',
};

/** "Label: value" lines of a submitted form to prepare_booking arguments (tests only). */
function bookingFromForm(text: string): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const line of text.split('\n')) {
    const i = line.indexOf(':');
    const key = i > 0 ? BOOKING_LABELS[line.slice(0, i).trim().toLowerCase()] : undefined;
    if (!key) continue;
    const v = line.slice(i + 1).trim();
    out[key] = ['packageQty', 'weight', 'budget', 'quoteWindowHours'].includes(key) ? Number(v.replace(/[^\d.]/g, '')) : v;
    // "Weight: 6 tonnes" (the form appends the unit) also gives the unit.
    if (key === 'weight' && /[a-z]/i.test(v) && out.weightUnit === undefined) out.weightUnit = v.replace(/[^a-z]/gi, '');
  }
  return out;
}

/** Weight with its unit word, and Contract or Broadcast, from a sentence (tests only). */
function weightAndMode(s: string): Record<string, string | number> {
  const w = s.match(/(d+(?:.d+)?)s*(ton|tonne|tonnes|kg|kilo|kilos|pounds|lbs?)/i);
  const m = s.match(/(contract|broadcast)/i);
  return { ...(w ? { weight: Number(w[1]), weightUnit: w[2].toLowerCase() } : {}), ...(m ? { sourcingMode: m[1].toLowerCase() } : {}) };
}

/** Deterministic suggested replies for tests: none after an error, Yes/No after a question, else next steps. */
function fakeSuggestions(content: string, card = false): string[] {
  const text = content.trim();
  if (card) return ['Change pickup date', 'Change truck type'];
  if (/^(sorry|i couldn't)/i.test(text)) return [];
  if (text.endsWith('?')) return ['Yes, confirm', 'No, cancel'];
  const number = text.match(TRIP_NUMBER)?.[0].toUpperCase();
  return number ? [`Show quotes for ${number}`, 'Show my shipments'] : ['Show my shipments', 'Show approvals'];
}

/** True when the last message is a successful prepare_ result (an action card is on its way to the user). */
const cardShown = (messages: ChatMessage[]) => {
  const last = messages[messages.length - 1];
  return last?.role === 'tool' && !!last.toolName?.startsWith('prepare_') && !/"prepared":\s*false|"error"/.test(last.content);
};

/**
 * Deterministic stand-in for tests (ASSISTANT_FAKE_MODEL=1, never in production).
 * A trip number calls get_trip, "approvals" calls list_approvals, "addresses" calls list_addresses, "book: key=value; ..." calls prepare_booking, "<action>: key=value; ..." calls that action's prepare tool (see ACTION_TOOL), "invoice: trip=SH-1" and "claims: trip=SH-1" read billing, and a tool result is summarised.
 */
export class FakeChatModel implements ChatModel {
  async complete(messages: ChatMessage[], tools: ToolSpec[], options?: CompleteOptions): Promise<ChatReply> {
    // The packaging estimate of a one-step booking: 50 kg bags; goods named "no-estimate" play an AI that fails.
    if (messages[0]?.content.startsWith('PACKAGING ESTIMATE')) {
      const q = JSON.parse(messages[1]!.content) as { goods: string; weightKg: number };
      if (/no-estimate/i.test(q.goods)) throw new Error('fake model: no estimate');
      return { content: JSON.stringify({ count: Math.ceil(q.weightKg / 50), unit: 'Bags' }), toolCalls: [] };
    }
    const reply = options?.toolChoice === "request_details" ? { content: "", toolCalls: [{ id: "fake-forced", name: "request_details", arguments: JSON.stringify(BOOKING_FORM) }] } : this.reply(messages, tools);
    // Like the real model, a final answer ends with the suggestions block (the service strips it).
    if (!reply.toolCalls.length && reply.content)
      reply.content += `\n<suggestions>${JSON.stringify(fakeSuggestions(reply.content, cardShown(messages)))}</suggestions>`;
    // Streaming: the final answer arrives in a few chunks so tests can see several deltas.
    if (options?.onDelta && reply.content) {
      const size = Math.max(1, Math.ceil(reply.content.length / 3));
      for (let i = 0; i < reply.content.length; i += size) options.onDelta(reply.content.slice(i, i + size));
    }
    return reply;
  }

  private reply(messages: ChatMessage[], _tools: ToolSpec[]): ChatReply {
    const last = messages[messages.length - 1];
    // A message typed in a shipment's chat carries its number in the system prompt ("which shipment is this?", "where is it?").
    const open = messages[0]?.content.match(/chat of shipment ([A-Z]{2,5}-\d[\w-]*?)\./)?.[1];
    // What this chat remembers: the user's earlier lines the model was given.
    if (last?.role === 'user' && /^what did i say here\??$/i.test(last.content))
      return { content: `Earlier here: ${messages.slice(0, -1).filter((m) => m.role === 'user').map((m) => m.content).join(' | ') || 'nothing'}`, toolCalls: [] };
    if (last?.role === 'user' && /^which shipment is this\??$/i.test(last.content))
      return { content: open ? `This is the chat of ${open}.` : 'This chat is not about one shipment.', toolCalls: [] };
    if (last?.role === 'user' && open && /^where is it\??$/i.test(last.content) && _tools.some((t) => t.name === 'get_trip'))
      return { content: '', toolCalls: [{ id: 'fake-it', name: 'get_trip', arguments: JSON.stringify({ number: open }) }] };
    const carrier = carrierFakeReply(messages);
    if (carrier) return carrier;
    if (last?.role === 'tool') {
      const asked = [...messages].reverse().find((m) => m.role === 'user')?.content ?? '';
      const number = asked.match(TRIP_NUMBER)?.[0].toUpperCase() ?? '';
      return { content: formatToolReply(last.toolName ?? '', last.content, number), toolCalls: [] };
    }
    const text = last?.content ?? '';
    const call = (name: string, args: object): ChatReply => ({
      content: '',
      toolCalls: [{ id: 'fake-1', name, arguments: JSON.stringify(args) }],
    });
    const action = text.match(ACTION_LINE);
    if (action) {
      const args: Record<string, unknown> = parsePairs(action[2]);
      for (const k of NUMERIC_KEYS) if (typeof args[k] === 'string' && args[k] !== '') args[k] = Number(args[k]);
      return call(ACTION_TOOL[action[1].toLowerCase()], args);
    }
    const booking = text.match(/^\s*book:(.*)$/is);
    if (booking) return call('prepare_booking', parsePairs(booking[1]));
    // A submitted booking form ("Pickup: ...", one line per field) goes straight to prepare_booking.
    if (/^Pickup:/m.test(text) && /^Drop:/m.test(text)) return call('prepare_booking', bookingFromForm(text));
    // Chosen form lines plus a final "Spoken: ..." line: merge them (spoken wins); all known goes to prepare_booking, else a pre-filled form.
    const spoken = text.match(/(?:^|\s)Spoken:\s*(.*)$/is);
    if (spoken) {
      const known = bookingFromForm(text.replace(/(?:^|\s)Spoken:.*$/gis, ''));
      const s = spoken[1];
      const w = s.match(/(\d+(?:\.\d+)?)\s*(?:ton|tonne|tonnes)/i);
      const q = s.match(/(\d+)\s*(bags?|cartons?|boxes)/i);
      const t = s.match(/(\d+\s*(?:ft|feet)\s*\w+)/i);
      const rep = s.match(/reporting\s+(?:at\s+)?(\d{1,2})(?::(\d{2}))?/i);
      Object.assign(known, weightAndMode(s));
      if (q) (known.packageQty = Number(q[1])), (known.packageUnit = q[2].replace(/s$/i, '').replace(/^./, (c) => c.toUpperCase()) + 's');
      if (t) known.truckType = t[1];
      if (/tomorrow|kal/i.test(s)) known.pickupDate = istToday(1);
      if (rep && typeof known.pickupDate === 'string')
        known.reportingAt = `${known.pickupDate}T${rep[1].padStart(2, '0')}:${rep[2] ?? '00'}`;
      if (known.pickupDate && !known.pickupAt) known.pickupAt = `${known.pickupDate}T${typeof known.reportingAt === 'string' ? known.reportingAt.slice(11) : '09:00'}`;
      if (known.weight !== undefined && !known.weightUnit) known.weightUnit = 'tonnes';
      const need = ['pickup', 'drop', 'material', 'pickupAt', 'weight'];
      if (need.every((k) => known[k] !== undefined && known[k] !== '')) return call('prepare_booking', known);
      return call('request_details', {
        ...BOOKING_FORM,
        fields: BOOKING_FORM.fields.map((f) => (known[f.key] !== undefined ? { ...f, value: known[f.key] } : f)),
      });
    }
    // A voice transcript with everything a booking needs goes straight to prepare_booking (no form).
    const isVoice = messages.some((m) => m.role === 'system' && /speech transcript/.test(m.content));
    if (isVoice && /book a (truck|shipment)/i.test(text)) {
      const r = text.match(/from\s+(.+?)\s+to\s+([A-Za-z]+)/i);
      const wm = weightAndMode(text);
      const q = text.match(/(\d+)\s*(bags?|cartons?|boxes)\s+(?:of\s+)?([A-Za-z ]+?)(?:,|\s+\d|$)/i);
      const t = text.match(/,\s*([^,]*?(?:ft|feet)[^,]*?)\s*,/i);
      const rep = text.match(/reporting\s+(?:at\s+)?(\d{1,2})(?::(\d{2}))?/i);
      if (r && wm.weight && q && /tomorrow|kal/i.test(text))
        return call('prepare_booking', {
          pickup: r[1],
          drop: r[2],
          pickupDate: istToday(1),
          ...(t ? { truckType: t[1].trim() } : {}),
          material: q[3].trim(),
          packageQty: Number(q[1]),
          packageUnit: q[2].replace(/s$/i, '').replace(/^./, (c) => c.toUpperCase()) + 's',
          ...wm,
          ...(rep ? { reportingAt: `${istToday(1)}T${rep[1].padStart(2, '0')}:${rep[2] ?? '00'}` } : {}),
        });
    }
    // A voice transcript (the service adds the voice note): the form comes back pre-filled with what was heard.
    if (/book a (truck|shipment)/i.test(text) && messages.some((m) => m.role === 'system' && /speech transcript/.test(m.content))) {
      const route = text.match(/from\s+(.+?)\s+to\s+([A-Za-z]+)/i);
      const weight = text.match(/(\d+(?:\.\d+)?)\s*(?:ton|tonne|tonnes)/i);
      const prefill: Record<string, string | number> = {
        ...(route ? { pickup: route[1], drop: route[2] } : {}),
        ...(/tomorrow|kal/i.test(text) ? { pickupDate: istToday(1) } : {}),
        ...weightAndMode(text),
      };
      return call('request_details', {
        ...BOOKING_FORM,
        fields: BOOKING_FORM.fields.map((f) => (f.key in prefill ? { ...f, value: prefill[f.key] } : f)),
      });
    }
    if (/book a (truck|shipment)/i.test(text)) return call('request_details', BOOKING_FORM);
    if (/addresses/i.test(text)) return call('list_addresses', {});
    // Smart booking reads (tests only): "recent bookings" / "repeat", and "recommend: weight=12; weightUnit=t; refrigerated=true".
    if (/recent bookings|repeat (my )?last|same as last time/i.test(text)) return call('recent_bookings', {});
    const rec = text.match(/^\s*recommend:(.*)$/is);
    if (rec) {
      const a: Record<string, unknown> = parsePairs(rec[1]);
      if (typeof a.weight === 'string') a.weight = Number(a.weight);
      for (const k of ['refrigerated', 'hazardous', 'oversized']) if (a[k] !== undefined) a[k] = a[k] === 'true';
      return call('recommend_truck', a);
    }
    const read = text.match(/^\s*(invoice|claims)\s*:(.*)$/is);
    if (read)
      return call(read[1].toLowerCase() === 'invoice' ? 'get_invoice' : 'list_claims', {
        number: parsePairs(read[2]).trip ?? '',
      });
    const trip = text.match(TRIP_NUMBER);
    if (trip && /quote/i.test(text)) return call('list_quotes', { number: trip[0] });
    if (trip) return call('get_trip', { number: trip[0] });
    if (/approval/i.test(text)) return call('list_approvals', {});
    if (/on the road|in transit/i.test(text)) return call('search_trips', { tab: 'transit' });
    if (/latest trip|trips/i.test(text)) return call('search_trips', {});
    return {
      content: 'I can look up a trip by its number, show its quotes, list trips, or list approvals waiting for you.',
      toolCalls: [],
    };
  }
}
