import type { ToolSpec } from './llm/chat-model';
import type { Tool } from './assistant.types';
import { SYSTEM_PROMPT } from './assistant.constants';
import { CARRIER_SYSTEM_PROMPT } from './assistant.carrier.constants';
import { SHIPPER_ACTIONS } from './actions/shipper.index';
import { CARRIER_ACTIONS } from './actions/carrier.index';
import { actionTool } from './tools/action.tool';
import { SHIPPER_TOOLS } from './tools/shipper.tools';
import { CARRIER_TOOLS } from './tools/carrier.tools';
import { REQUEST_DETAILS_TOOL } from './assistant.forms';

export interface Toolset {
  tools: Tool[];
  specs: ToolSpec[];
  systemPrompt: string;
  /** The page of a trip (load) the chat links to. */
  tripHref(id: string): string;
}

const build = (tools: Tool[], systemPrompt: string, tripHref: (id: string) => string): Toolset => ({
  tools,
  specs: tools.map((t) => t.spec),
  systemPrompt,
  tripHref,
});

const SHIPPER = build(
  [REQUEST_DETAILS_TOOL, ...SHIPPER_TOOLS, ...SHIPPER_ACTIONS.map(actionTool)],
  SYSTEM_PROMPT,
  (id) => `/shipments/${id}`,
);
const CARRIER = build(
  [REQUEST_DETAILS_TOOL, ...CARRIER_TOOLS, ...CARRIER_ACTIONS.map(actionTool)],
  CARRIER_SYSTEM_PROMPT,
  (id) => `/carrier/shipments/${id}`,
);

const GREETING =
  /^\s*(hi+|hello|hey|namaste|namaskar|vanakkam|thanks?|thank you|ok(ay)?|good (morning|evening|afternoon))\W*$/i;
const BOOKING_NAMES = ['list_addresses', 'prepare_booking', 'prepare_edit_booking'];
const SHIPPER_READS = [
  'search_trips',
  'get_trip',
  'list_quotes',
  'list_approvals',
  'list_addresses',
  'get_invoice',
  'list_claims',
];
const CARRIER_READS = ['list_loads', 'get_load'];

/** Keyword rules: a matching message gets that group of tools (groups of several matches are joined). */
const RULES: Record<'SHIPPER' | 'CARRIER', { test: RegExp; names: string[] }[]> = {
  SHIPPER: [
    {
      test: /\b(book|booking|truck|gaadi|gadi|chahiye|pickup|drop|bags?|tonnes?|tons?|reporting|spoken|se)\b/i,
      names: BOOKING_NAMES,
    },
    {
      test: /\b(shipments?|trips?|sh-\d+|lr|status|road|transit|where|quotes?|show|list|latest|pending|delayed|late|carriers?)\b/i,
      names: SHIPPER_READS,
    },
    {
      test: /\b(approv\w*|reject\w*)\b/i,
      names: [
        ...SHIPPER_READS,
        'prepare_approve_item',
        'prepare_reject_item',
        'prepare_approve_fix',
        'prepare_reject_fix',
      ],
    },
    {
      test: /\b(invoices?|payments?|pay|paid|claims?|pod|hard copy|query)\b/i,
      names: [
        ...SHIPPER_READS,
        'prepare_approve_invoice',
        'prepare_query_invoice',
        'prepare_record_payment',
        'prepare_raise_claim',
        'prepare_withdraw_claim',
        'prepare_accept_pod',
        'prepare_mark_hard_copy',
      ],
    },
    {
      test: /\b(cancel\w*|send again|resend|extend|edit|change)\b/i,
      names: [
        ...SHIPPER_READS,
        'prepare_cancel_trip',
        'prepare_send_again',
        'prepare_extend_deadline',
        'prepare_edit_booking',
      ],
    },
  ],
  CARRIER: [
    {
      test: /\b(loads?|offers?|accept|decline|quote|rate|shipments?|show|list)\b/i,
      names: [...CARRIER_READS, 'prepare_accept_offer', 'prepare_decline_offer'],
    },
    {
      test: /\b(trucks?|drivers?|assign\w*|fleet|vehicles?)\b/i,
      names: [...CARRIER_READS, 'list_fleet', 'prepare_assign_truck'],
    },
    {
      test: /\b(deliver\w*|reached|loaded|started|events?|problems?|breakdown|accident|delay\w*|fix|swap|resolve\w*)\b/i,
      names: [
        ...CARRIER_READS,
        'prepare_add_trip_event',
        'prepare_mark_delivered',
        'prepare_report_problem',
        'prepare_propose_fix',
        'prepare_resolve_problem',
      ],
    },
    {
      test: /\b(pod|claims?|photo|lr|attached)\b/i,
      names: [...CARRIER_READS, 'list_claims', 'prepare_upload_pod', 'prepare_respond_claim'],
    },
    {
      test: /\b(invoices?|bill\w*|payments?|reminder)\b/i,
      names: [
        ...CARRIER_READS,
        'list_billing',
        'prepare_send_invoice',
        'prepare_send_invoice_reminder',
        'prepare_approve_carrier_invoice',
        'prepare_reject_carrier_invoice',
      ],
    },
  ],
};

/**
 * The tool specs this message can need (every spec costs prompt tokens on every model call): none for a
 * greeting, the matching groups plus request_details otherwise, and every tool when nothing matches. An
 * answer to an open form that names no keyword also gets every tool, as the form may be for any action.
 */
export function specsFor(
  type: 'SHIPPER' | 'CARRIER',
  toolset: Toolset,
  message: string,
  formOpen: boolean,
): ToolSpec[] {
  if (GREETING.test(message)) return [];
  const submitted = /^(Spoken|Pickup|Drop):/im.test(message);
  const names = new Set<string>();
  for (const rule of RULES[type])
    if (rule.test.test(message) || (type === 'SHIPPER' && submitted && rule.names === BOOKING_NAMES))
      rule.names.forEach((n) => names.add(n));
  if (!names.size || (formOpen && !submitted && names.size < 3)) return toolset.specs;
  names.add('request_details');
  return toolset.specs.filter((s) => names.has(s.name));
}

/** One assistant router serves both workspaces; the signed-in user's company type picks tools and prompt. */
export const toolsetFor = (companyType: 'SHIPPER' | 'CARRIER'): Toolset =>
  companyType === 'CARRIER' ? CARRIER : SHIPPER;
