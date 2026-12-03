/** Approvals are not listed: they can't be switched off, they're how work moves. */
export const MESSAGE_TYPES = ['truckConfirmed', 'tracking', 'delivered', 'dailySummary', 'invoices'] as const;
export const DEFAULT_PREFS = {
  truckConfirmed: true,
  tracking: true,
  delivered: true,
  dailySummary: false,
  invoices: false,
};
export const QUIET = ['', '22:00-07:00', '21:00-08:00', '23:00-06:00'];
