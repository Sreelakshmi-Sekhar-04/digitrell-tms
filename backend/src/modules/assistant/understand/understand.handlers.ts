/** The role handlers by company type (kept apart from the service so the fake model can use them without a cycle). */
import { carrierHandler } from './understand.carrier';
import { shipperHandler } from './understand.shipper';
import type { Role, RoleHandler } from './understand.types';

export const HANDLERS: Record<Role, RoleHandler> = { SHIPPER: shipperHandler, CARRIER: carrierHandler };
