import { CARRIER_ACTIONS } from '../actions/carrier.index';
import { CARRIER_TOOLS } from '../tools/carrier.tools';
import type { ChatMessage, ChatReply } from './chat-model';

/**
 * The fake model's carrier side (tests only). A message is `<name>: key=value; key=value` where name is an
 * action kind (ACCEPT_OFFER: number=SH-1042) or a read tool (list_loads: view=offers; get_load: number=SH-1042).
 * It calls the matching tool once, then summarises the result. Values are coerced to the tool's declared types.
 */

type Obj = Record<string, unknown>;
type Schema = { properties?: Record<string, { type?: string }> };

const TOOLS = new Map<string, Schema>([
  ...CARRIER_TOOLS.map((t) => [t.spec.name, t.spec.parameters as Schema] as const),
  ...CARRIER_ACTIONS.map((a) => [a.tool.name, a.tool.parameters as Schema] as const),
]);
const KIND_TO_TOOL = new Map(CARRIER_ACTIONS.map((a) => [a.kind.toLowerCase(), a.tool.name]));

function coerce(value: string, type?: string): unknown {
  if (type === 'number') return Number(value);
  if (type === 'boolean') return /^(true|yes|1)$/i.test(value);
  return value;
}

function parse(text: string, schema: Schema): Obj {
  const out: Obj = {};
  for (const part of text.split(';')) {
    const i = part.indexOf('=');
    if (i <= 0) continue;
    const key = part.slice(0, i).trim();
    out[key] = coerce(part.slice(i + 1).trim(), schema.properties?.[key]?.type);
  }
  return out;
}

const bullet = (v: unknown): string =>
  Object.values(v as Obj)
    .filter((x) => x !== null && ['string', 'number', 'boolean'].includes(typeof x))
    .slice(0, 5)
    .join(' · ');

function summarise(tool: string, data: Obj): string {
  if (data.prepared === true) {
    const lines = ((data.summary as Obj[]) ?? []).map((l) => `• ${l.label}: ${l.value}`);
    return ['Ready. Check the card and press the confirm button.', ...lines].join('\n');
  }
  if (data.prepared === false || data.error) {
    const problems = ((data.problems as Obj[]) ?? []).map((p) => `• ${p.problem}`);
    const fields = Object.values((data.fields as Obj) ?? {}).map((m) => `• ${m}`);
    return [`I couldn't do that: ${data.error ?? 'I need a bit more.'}`, ...problems, ...fields].join('\n');
  }
  const lists = Object.entries(data).filter(([, v]) => Array.isArray(v) || (v && typeof v === 'object' && 'list' in v));
  const lines = lists.flatMap(([k, v]) => {
    const rows = (Array.isArray(v) ? v : (v as { list: unknown[] }).list) as unknown[];
    return rows.length ? [`${k}:`, ...rows.slice(0, 5).map((r) => `• ${bullet(r)}`)] : [`${k}: none`];
  });
  return [`${tool}:`, ...(lines.length ? lines : [bullet(data)])].join('\n');
}

/** A reply for a carrier message or tool result, or null when this is not a carrier turn (the caller carries on). */
export function carrierFakeReply(messages: ChatMessage[]): ChatReply | null {
  const last = messages[messages.length - 1];
  if (last?.role === 'tool') {
    if (!TOOLS.has(last.toolName ?? '')) return null;
    let data: Obj;
    try {
      data = JSON.parse(last.content) as Obj;
    } catch {
      return { content: "Sorry, I couldn't read that result.", toolCalls: [] };
    }
    return { content: summarise(last.toolName ?? '', data), toolCalls: [] };
  }
  // "form: ..." asks for a problem report through an inline form (tests only).
  if (/^\s*form\s*:/i.test(last?.content ?? ''))
    return {
      content: '',
      toolCalls: [
        {
          id: 'fake-1',
          name: 'request_details',
          arguments: JSON.stringify({
            title: 'Report a problem',
            fields: [
              { key: 'kind', label: 'Problem', kind: 'choice', source: 'exceptionKind' },
              { key: 'description', label: 'Details', kind: 'text', required: false },
            ],
          }),
        },
      ],
    };
  // Only the first line: attachments add a note on the following lines.
  const m = (last?.content ?? '').split('\n')[0].match(/^\s*([a-z_]+)\s*:(.*)$/i);
  if (!m) return null;
  const name = KIND_TO_TOOL.get(m[1].toLowerCase()) ?? (TOOLS.has(m[1].toLowerCase()) ? m[1].toLowerCase() : null);
  if (!name) return null;
  return {
    content: '',
    toolCalls: [{ id: 'fake-1', name, arguments: JSON.stringify(parse(m[2], TOOLS.get(name)!)) }],
  };
}
