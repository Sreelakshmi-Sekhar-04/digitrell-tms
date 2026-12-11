// Roles, portals and permissions: the one place access rules are written down (docs/portals/RBAC.md).
// Every guard reads these lists; no screen or service checks a role name of its own for these permissions.
// Change only with lead review.

import { CARRIER_ROLES } from './carrier.constants';
import { SHIPPER_ROLES } from './master.constants';

/** Roles that sign in to a portal of their own instead of the shipper or carrier workspace. */
export const PORTAL_ROLES = ['DRIVER', 'CONSIGNEE'] as const;
export type PortalRole = (typeof PORTAL_ROLES)[number];

/** Which app a signed-in user works in. Internal users get their company's workspace. */
export const PORTALS = ['SHIPPER', 'CARRIER', 'DRIVER', 'CONSIGNEE'] as const;
export type Portal = (typeof PORTALS)[number];

export const PERMISSIONS = [
  'shipment.view',
  'shipment.create',
  'shipment.update',
  'shipment.assign_consignee',
  'trip.view',
  'trip.assign_driver',
  'trip.update_status',
  'trip.report_exception',
  'pod.upload',
  'consignee.view',
  'consignee.create',
  'consignee.update',
  'consignee.manage_access',
  'consignee.confirm_delivery',
  'driver.view',
  'driver.manage',
  'driver.manage_access',
  'driver.view_assigned_trips',
  'driver.update_assigned_trip',
  'master.manage',
  'policy.manage',
  'user.manage',
  'rates.view',
  // LR, POD, receipt and expenses (docs/portals/LR-POD-PLAN.md)
  'lr.view',
  'lr.manage',
  'pod.verify',
  'delivery.record_receipt',
  'delivery.resolve_discrepancy',
  'expense.submit',
  'expense.review',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const SHIPPER_ALL: Permission[] = [
  'shipment.view',
  'shipment.create',
  'shipment.update',
  'shipment.assign_consignee',
  'trip.view',
  'consignee.view',
  'consignee.create',
  'consignee.update',
  'consignee.manage_access',
  'driver.view',
  'master.manage',
  'policy.manage',
  'user.manage',
  'rates.view',
  'lr.view',
  'pod.verify',
  'delivery.record_receipt',
  'delivery.resolve_discrepancy',
];

/**
 * What each role may do. Mapping to the requested roles (docs/portals/RBAC.md):
 * Shipper Admin = LOGISTICS_HEAD, Logistics Manager = APPROVER, Operations Executive = BOOKING_EXECUTIVE,
 * Carrier Admin = OWNER, Carrier Dispatcher = TRAFFIC_MANAGER. ACCOUNTS_PAYABLE and carrier ACCOUNTS are kept.
 * Booking and editing stay open to every shipper role, as before this change.
 */
export const ROLE_PERMISSIONS: Record<string, readonly Permission[]> = {
  // Shipper
  LOGISTICS_HEAD: SHIPPER_ALL,
  APPROVER: SHIPPER_ALL.filter((p) => !['master.manage', 'policy.manage', 'user.manage'].includes(p)),
  BOOKING_EXECUTIVE: [
    'shipment.view',
    'shipment.create',
    'shipment.update',
    'shipment.assign_consignee',
    'trip.view',
    'consignee.view',
    'consignee.create',
    'consignee.update',
    'driver.view',
    'rates.view',
    'lr.view',
    'delivery.record_receipt',
  ],
  ACCOUNTS_PAYABLE: [
    'shipment.view',
    'shipment.create',
    'shipment.update',
    'trip.view',
    'consignee.view',
    'rates.view',
    'lr.view',
  ],
  // Carrier
  OWNER: [
    'shipment.view',
    'trip.view',
    'trip.assign_driver',
    'trip.update_status',
    'trip.report_exception',
    'pod.upload',
    'lr.view',
    'lr.manage',
    'expense.submit',
    'expense.review',
    'driver.view',
    'driver.manage_access',
    'policy.manage',
    'user.manage',
    'rates.view',
  ],
  TRAFFIC_MANAGER: [
    'shipment.view',
    'trip.view',
    'trip.assign_driver',
    'trip.update_status',
    'trip.report_exception',
    'pod.upload',
    'lr.view',
    'lr.manage',
    'expense.submit',
    'driver.view',
    'driver.manage',
    'driver.manage_access',
  ],
  ACCOUNTS: ['shipment.view', 'trip.view', 'driver.view', 'rates.view', 'lr.view', 'expense.review'],
  // Portals
  DRIVER: [
    'driver.view_assigned_trips',
    'driver.update_assigned_trip',
    'trip.report_exception',
    'pod.upload',
    'expense.submit',
  ],
  CONSIGNEE: ['shipment.view', 'consignee.confirm_delivery'],
};

/** Every permission held by a user with these roles (main role plus extra carrier roles). */
export function permissionsOf(roles: readonly string[]): Permission[] {
  const out = new Set<Permission>();
  for (const r of roles) for (const p of ROLE_PERMISSIONS[r] ?? []) out.add(p);
  return [...out];
}

/** Roles an internal user can be given in each workspace (portal roles are granted from the driver / consignee master). */
export const INTERNAL_ROLES = [...SHIPPER_ROLES, ...CARRIER_ROLES] as readonly string[];

export const isPortalRole = (role: string): role is PortalRole => (PORTAL_ROLES as readonly string[]).includes(role);

/** Prisma filter for internal (workspace) users: excludes driver and consignee portal logins. */
export const INTERNAL_USER = { role: { notIn: [...PORTAL_ROLES] as string[] } };
