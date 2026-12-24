import { ACTION_TEXT } from '../trips/trip.constants';

/** Plain-words lines for settings changes (the trip actions come from ACTION_TEXT). */
export const SETTINGS_TEXT: Record<string, (d: Record<string, unknown>) => string> = {
  POLICY_UPDATED: () => 'Policies changed',
  LANE_CREATED: (d) => `Lane ${d.lane} added`,
  LANE_UPDATED: (d) =>
    `Lane updated${d.awardRule ? ` (award rule: ${d.awardRule === 'AUTO_LOWEST' ? 'automatic' : 'ask me'})` : ''}`,
  ADDRESS_CREATED: (d) => `Address ${d.name} added`,
  ADDRESS_UPDATED: () => 'Address updated',
  CARRIER_INVITED: (d) => `Carrier ${d.name} added`,
  USER_INVITED: (d) => `User invited as ${String(d.role).toLowerCase().replace(/_/g, ' ')}`,
  USER_UPDATED: () => 'User updated',
  USER_DEACTIVATED: () => 'User deactivated',
  USER_REINVITED: () => 'New invite link created',
  INVITE_ACCEPTED: () => 'Joined from an invite',
};
export const TEXT = { ...ACTION_TEXT, ...SETTINGS_TEXT };

/** Filter groups shown in the "Action type" dropdown. */
export const ACTION_GROUPS: Record<string, string[]> = {
  decisions: [
    'AWARDED',
    'AWARD_UNDONE',
    'QUOTES_REJECTED',
    'POD_ACCEPTED',
    'FIX_APPROVED',
    'FIX_REJECTED',
    'INVOICE_APPROVED',
    'INVOICE_QUERIED',
  ],
  money: [
    'AWARDED',
    'INVOICE_RECEIVED',
    'INVOICE_APPROVED',
    'INVOICE_QUERIED',
    'INVOICE_PAID',
    'CLAIM_RAISED',
    'CLAIM_ACCEPTED',
    'CLAIM_DISPUTED',
    'CLAIM_WITHDRAWN',
  ],
  changes: ['TRIP_CANCELLED', 'BOOKING_EDITED', 'GOODS_INVOICE_UPDATED', 'DEADLINE_EXTENDED', 'CARRIERS_ADDED'],
  settings: Object.keys(SETTINGS_TEXT),
};

/** Entries per page. */
export const PAGE = 50;
