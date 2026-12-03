import type { AssistantStreamEvent } from '@/types/assistant.types';

const KNOWN = new Set(['conversation', 'tool', 'delta', 'done', 'error']);

/**
 * Splits buffered SSE text into complete events and the unfinished remainder.
 * Events are `event: <name>\ndata: <json>\n\n`; unknown or malformed events are skipped.
 */
export function parseSse(buffer: string): { events: AssistantStreamEvent[]; rest: string } {
  const normalised = buffer.replace(/\r\n?/g, '\n');
  const blocks = normalised.split('\n\n');
  const rest = blocks.pop() ?? '';
  const events: AssistantStreamEvent[] = [];
  for (const block of blocks) {
    let name = 'message';
    const data: string[] = [];
    for (const line of block.split('\n')) {
      if (line.startsWith(':')) continue;
      if (line.startsWith('event:')) name = line.slice(6).trim();
      else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
    }
    if (!KNOWN.has(name) || data.length === 0) continue;
    try {
      events.push({ event: name, data: JSON.parse(data.join('\n')) } as AssistantStreamEvent);
    } catch {
      /* skip a malformed event */
    }
  }
  return { events, rest };
}
