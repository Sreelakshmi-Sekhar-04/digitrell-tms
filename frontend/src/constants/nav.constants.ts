import type { NavItem } from '@/types/nav.types';

export const SHIPPER_NAV: NavItem[] = [
  { href: '/', label: 'Home', primaryOnPhone: true },
  { href: '/shipments', label: 'Shipments', primaryOnPhone: true },
  { href: '/approvals', label: 'Approvals', primaryOnPhone: true },
  // Carriers, rate cards, lanes, addresses and users. New shipments start from Shipments (and Home).
  { href: '/masters', label: 'Master data' },
  { href: '/reports', label: 'Reports' },
  { href: '/policies', label: 'Policies' },
];

export const CARRIER_NAV: NavItem[] = [
  { href: '/carrier', label: 'Home', primaryOnPhone: true },
  { href: '/carrier/shipments', label: 'Shipments', primaryOnPhone: true },
  { href: '/carrier/approvals', label: 'Approvals', primaryOnPhone: true },
  { href: '/carrier/fleet', label: 'Carrier management' },
  { href: '/carrier/reports', label: 'Reports' },
  { href: '/carrier/policies', label: 'Policies' },
];

/** Each workspace's Home is active only on its own page. */
export const HOMES = ['/', '/carrier'];

/** Pages without a menu item of their own, highlighted under the item they belong to. */
export const SECTION_OF: Record<string, string> = { '/shipments/new': '/shipments' };
