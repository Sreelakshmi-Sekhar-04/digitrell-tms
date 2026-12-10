/** Where each AI insight target leads on the carrier side. */
export const CARRIER_TARGET_HREF: Record<string, string> = {
  quotes: '/carrier/shipments?tab=action',
  rates: '/carrier/fleet?tab=rates',
  fleet: '/carrier/fleet',
  documents: '/carrier/fleet',
  pods: '/carrier/shipments?tab=delivered',
  invoices: '/carrier/shipments?tab=delivered',
  shipments: '/carrier/shipments',
};
