/** What a commitment counts: trucks or shipments (one trip uses one truck, so both count trips). */
export const CAPACITY_UNITS = ['TRUCKS', 'SHIPMENTS'] as const;
export type CapacityUnit = (typeof CAPACITY_UNITS)[number];

/** The period a commitment resets on, India time: the day, Monday to Sunday, or the calendar month. */
export const CAPACITY_PERIODS = ['DAILY', 'WEEKLY', 'MONTHLY'] as const;
export type CapacityPeriod = (typeof CAPACITY_PERIODS)[number];

/** Upper limit for a commitment's maximum per period. */
export const CAPACITY_MAX_QTY = 1000;
