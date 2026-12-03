/** Sort order of rate cards by status. */
export const RATE_STATUS_ORDER = { ACTIVE: 0, UPCOMING: 1, EXPIRED: 2, INACTIVE: 3 } as const;

/** The agents whose autonomy level the owner sets in Policies. */
export const AGENTS = ['quote', 'truckAssignment', 'documents', 'billing'] as const;
export type Agent = (typeof AGENTS)[number];

/** How long a new user's invite link works. */
export const INVITE_DAYS = 7;
