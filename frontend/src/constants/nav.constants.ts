import type { NavItem } from '@/types/nav.types';

export const SHIPPER_NAV: NavItem[] = [
  { href: '/', label: 'Home', icon: 'home', primaryOnPhone: true },
  { href: '/shipments', label: 'Shipments', icon: 'shipments', primaryOnPhone: true },
  { href: '/approvals', label: 'Approvals', icon: 'approvals', primaryOnPhone: true },
  // Carriers, rate cards, lanes, addresses and users. New shipments start from Shipments (and Home).
  { href: '/masters', label: 'Master data', icon: 'masters', group: 'manage' },
  { href: '/reports', label: 'Reports', icon: 'reports', group: 'manage' },
  { href: '/policies', label: 'Policies', icon: 'policies', group: 'manage' },
];

export const CARRIER_NAV: NavItem[] = [
  { href: '/carrier', label: 'Home', icon: 'home', primaryOnPhone: true },
  { href: '/carrier/shipments', label: 'Shipments', icon: 'shipments', primaryOnPhone: true },
  { href: '/carrier/approvals', label: 'Approvals', icon: 'approvals', primaryOnPhone: true },
  { href: '/carrier/fleet', label: 'Carrier management', icon: 'fleet', group: 'manage' },
  { href: '/carrier/reports', label: 'Reports', icon: 'reports', group: 'manage' },
  { href: '/carrier/policies', label: 'Policies', icon: 'policies', group: 'manage' },
];

/** Each workspace's Home is active only on its own page. */
export const HOMES = ['/', '/carrier'];

/** Pages without a menu item of their own, highlighted under the item they belong to. */
export const SECTION_OF: Record<string, string> = { '/shipments/new': '/shipments' };
