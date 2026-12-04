import type { ChatMessage, ChatModel, ChatReply, CompleteOptions, ToolSpec } from './chat-model';

import { formatToolReply } from './fake.format';
import { carrierFakeReply } from './fake.carrier';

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
};
const NUMERIC_KEYS = ['hours', 'qty', 'unitValue', 'weightTonnes', 'amount'];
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

/**
 * Deterministic stand-in for tests (ASSISTANT_FAKE_MODEL=1, never in production).
 * A trip number calls get_trip, "approvals" calls list_approvals, "addresses" calls list_addresses, "book: key=value; ..." calls prepare_booking, "<action>: key=value; ..." calls that action's prepare tool (see ACTION_TOOL), "invoice: trip=SH-1" and "claims: trip=SH-1" read billing, and a tool result is summarised.
 */
export class FakeChatModel implements ChatModel {
  async complete(messages: ChatMessage[], tools: ToolSpec[], options?: CompleteOptions): Promise<ChatReply> {
    const reply = this.reply(messages, tools);
    // Streaming: the final answer arrives in a few chunks so tests can see several deltas.
    if (options?.onDelta && reply.content) {
      const size = Math.max(1, Math.ceil(reply.content.length / 3));
      for (let i = 0; i < reply.content.length; i += size) options.onDelta(reply.content.slice(i, i + size));
    }
    return reply;
  }

  private reply(messages: ChatMessage[], _tools: ToolSpec[]): ChatReply {
    const last = messages[messages.length - 1];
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
    if (/addresses/i.test(text)) return call('list_addresses', {});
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
