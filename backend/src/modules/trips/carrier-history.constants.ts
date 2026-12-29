/*
 * Warnings about a carrier on the booking screen. Built only from this shipper's own trips with the
 * carrier (never other shippers' data), and only shown when a count crosses its threshold.
 */

/** How many of the carrier's latest measurable shipments / offers each rate looks at. */
export const HISTORY_RECENT = 5;
export const HISTORY_RECENT_OFFERS = 6;
/** Breakdowns, delays and claims look back this many days. */
export const HISTORY_DAYS = 90;
/** Trips and offers older than this are never read for warnings. */
export const HISTORY_WINDOW_DAYS = 180;
/** Safety caps on rows read per request (newest first). */
export const HISTORY_MAX_TRIPS = 500;
export const HISTORY_MAX_OFFERS = 300;

/** Reached pickup later than the reporting time plus this grace counts as late. */
export const LATE_PICKUP_GRACE_MIN = 30;
/** A POD received more than this many days after delivery (or still missing after that long) is slow. */
export const SLOW_POD_DAYS = 3;

/** A warning shows when at least this many of the recent shipments / offers / events are bad. */
export const WARN_LATE_PICKUP = 2;
export const WARN_LATE_DELIVERY = 2;
export const WARN_OFFERS_MISSED = 3;
export const WARN_BREAKDOWNS = 2;
export const WARN_CLAIMS = 1;
export const WARN_SLOW_POD = 2;

/**
 * The "Suggested" carrier is the cheapest one with no warnings. A carrier with warnings is only suggested
 * over it when its rate is at least this many percent lower (and the reason says so).
 */
export const SUGGEST_MUCH_CHEAPER_PCT = 15;

/** At most this many warnings per carrier, most serious first. */
export const MAX_WARNINGS = 3;

/** Most serious first. */
export const WARNING_ORDER = ['CLAIMS', 'BREAKDOWNS', 'OFFERS_MISSED', 'LATE_PICKUP', 'LATE_DELIVERY', 'SLOW_POD'] as const;
export type WarningCode = (typeof WARNING_ORDER)[number];
