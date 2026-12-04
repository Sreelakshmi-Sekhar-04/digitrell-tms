import type { Tool } from '../assistant.types';

/**
 * Carrier lookup tools (owner: kiran). Every tool calls an existing carrier service with ctx.companyId and
 * ctx.user; changes go through an action in actions/carrier/*.action.ts, never straight from a tool.
 */
export const CARRIER_TOOLS: Tool[] = [
  {
    spec: {
      name: 'carrier_actions_info',
      description:
        'Call when the user asks the assistant to do something for their carrier company (quote, pass, assign a truck, upload a POD, invoice). Returns what the assistant can do today.',
      parameters: { type: 'object', properties: {} },
    },
    label: 'Checking what I can do',
    async run() {
      return {
        available: false,
        message:
          'Carrier actions in the assistant are coming soon. For now tell the user to use the Loads screen for quotes, trucks, PODs and invoices.',
      };
    },
  },
];
