import type { ChatMessage, ChatModel, ChatReply, CompleteOptions, ToolSpec } from './chat-model';

import { formatToolReply } from './fake.format';

const TRIP_NUMBER = /\b[A-Z]{2,3}-\d+\b/i;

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
 * A trip number calls get_trip, "approvals" calls list_approvals, "addresses" calls list_addresses, "book: key=value; ..." calls prepare_booking, and a tool result is summarised.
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
    const booking = text.match(/^\s*book:(.*)$/is);
    if (booking) return call('prepare_booking', parsePairs(booking[1]));
    if (/addresses/i.test(text)) return call('list_addresses', {});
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
