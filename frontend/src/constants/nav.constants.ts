import type { NavItem } from '@/types/nav.types';

export const SHIPPER_NAV: NavItem[] = [
  { href: '/', label: 'Home', icon: 'home', primaryOnPhone: true },
  { href: '/shipments', label: 'Shipments', icon: 'shipments', primaryOnPhone: true },
  { href: '/approvals', label: 'Approvals', icon: 'approvals', primaryOnPhone: true },
  // Carriers, rate cards, lanes, addresses and users. New shipments start from Shipments (and Home).
  { href: '/masters', label: 'Master data', icon: 'masters' },
  { href: '/reports', label: 'Reports', icon: 'reports' },
  { href: '/ai-insights', label: 'AI insights', icon: 'insights' },
  { href: '/policies', label: 'Policies', icon: 'policies' },
];

export const CARRIER_NAV: NavItem[] = [
  { href: '/carrier', label: 'Home', icon: 'home', primaryOnPhone: true },
  { href: '/carrier/shipments', label: 'Shipments', icon: 'shipments', primaryOnPhone: true },
  { href: '/carrier/approvals', label: 'Approvals', icon: 'approvals', primaryOnPhone: true },
  { href: '/carrier/fleet', label: 'Carrier management', icon: 'fleet' },
  { href: '/carrier/reports', label: 'Reports', icon: 'reports' },
  { href: '/carrier/ai-insights', label: 'AI insights', icon: 'insights' },
  { href: '/carrier/policies', label: 'Policies', icon: 'policies' },
];

/** Driver portal: mobile-first, five items in the bottom bar. */
export const DRIVER_NAV: NavItem[] = [
  { href: '/driver', label: 'Home', icon: 'home', primaryOnPhone: true },
  { href: '/driver/trips', label: 'My trips', icon: 'shipments', primaryOnPhone: true },
  { href: '/driver/history', label: 'Trip history', icon: 'history', primaryOnPhone: true },
  { href: '/driver/notifications', label: 'Notifications', icon: 'bell', primaryOnPhone: true },
  { href: '/driver/profile', label: 'Profile', icon: 'profile', primaryOnPhone: true },
];

/** Consignee portal: receiving only. */
export const CONSIGNEE_NAV: NavItem[] = [
  { href: '/consignee', label: 'Home', icon: 'home', primaryOnPhone: true },
  { href: '/consignee/incoming', label: 'Incoming', icon: 'shipments', primaryOnPhone: true },
  { href: '/consignee/history', label: 'Delivery history', icon: 'history', primaryOnPhone: true },
  { href: '/consignee/notifications', label: 'Notifications', icon: 'bell', primaryOnPhone: true },
  { href: '/consignee/profile', label: 'Profile', icon: 'profile', primaryOnPhone: true },
];

/** Each workspace's Home is active only on its own page. */
export const HOMES = ['/', '/carrier', '/driver', '/consignee'];

/** Pages without a menu item of their own, highlighted under the item they belong to. */
export const SECTION_OF: Record<string, string> = { '/shipments/new': '/shipments' };
