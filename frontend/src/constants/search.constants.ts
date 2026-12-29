import type { SearchPage } from '@/types/search.types';

/** Pages the header search can jump to besides the menu items. */
export const SHIPPER_JUMPS: SearchPage[] = [
  { href: '/shipments/new', label: 'Book a shipment', icon: 'plus' },
  { href: '/masters?tab=carriers', label: 'Carriers', icon: 'database' },
  { href: '/masters?tab=rate-cards', label: 'Rate cards', icon: 'database' },
  { href: '/masters?tab=lanes', label: 'Lanes', icon: 'database' },
  { href: '/masters?tab=addresses', label: 'Locations', icon: 'pin' },
  { href: '/masters?tab=users', label: 'Users and roles', icon: 'users' },
  { href: '/reports/activity', label: 'Activity log', icon: 'clock' },
  { href: '/profile/messages', label: 'My messages', icon: 'mail' },
];
export const CARRIER_JUMPS: SearchPage[] = [];
