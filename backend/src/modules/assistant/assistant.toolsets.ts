import type { ToolSpec } from './llm/chat-model';
import type { Tool } from './assistant.types';
import { SYSTEM_PROMPT } from './assistant.constants';
import { CARRIER_SYSTEM_PROMPT } from './assistant.carrier.constants';
import { SHIPPER_ACTIONS } from './actions/shipper.index';
import { CARRIER_ACTIONS } from './actions/carrier.index';
import { actionTool } from './tools/action.tool';
import { SHIPPER_TOOLS } from './tools/shipper.tools';
import { CARRIER_TOOLS } from './tools/carrier.tools';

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

const SHIPPER = build([...SHIPPER_TOOLS, ...SHIPPER_ACTIONS.map(actionTool)], SYSTEM_PROMPT, (id) => `/shipments/${id}`);
const CARRIER = build(
  [...CARRIER_TOOLS, ...CARRIER_ACTIONS.map(actionTool)],
  CARRIER_SYSTEM_PROMPT,
  (id) => `/carrier/shipments/${id}`,
);

/** One assistant router serves both workspaces; the signed-in user's company type picks tools and prompt. */
export const toolsetFor = (companyType: 'SHIPPER' | 'CARRIER'): Toolset =>
  companyType === 'CARRIER' ? CARRIER : SHIPPER;
