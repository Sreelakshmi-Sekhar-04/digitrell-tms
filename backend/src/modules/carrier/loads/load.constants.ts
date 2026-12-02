/** Quote requests still open for offers. */
export const OPEN = ['QUOTES_REQUESTED', 'QUOTES_RECEIVED'] as const;

/** Lists and Home show the most recent loads; older ones are reached by search in a later phase. */
export const LIST_LIMIT = 300;

/** List order of the load groups: needs action first. */
export const RANK = { action: 0, transit: 1, waiting: 2, delivered: 3, closed: 4 } as const;
