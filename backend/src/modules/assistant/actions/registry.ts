import type { ActionDefinition } from '../assistant.types';
import { CARRIER_ACTIONS } from './carrier.index';
import { SHIPPER_ACTIONS } from './shipper.index';

/** Every action kind, shipper and carrier. Kinds are unique; a duplicate stops the server at start-up. */
const BY_KIND = new Map<string, ActionDefinition>();
for (const def of [...SHIPPER_ACTIONS, ...CARRIER_ACTIONS]) {
  if (BY_KIND.has(def.kind)) throw new Error(`Duplicate assistant action kind ${def.kind}`);
  BY_KIND.set(def.kind, def);
}

export const actionFor = (kind: string): ActionDefinition | undefined => BY_KIND.get(kind);
