// Role-based permissions (driver and consignee modules). Change only with lead review.
//
// Spec roles map onto the existing roles; nothing new is added where an existing role is equivalent:
//   Shipper Admin → LOGISTICS_HEAD · Logistics Manager → APPROVER · Operations Executive → BOOKING_EXECUTIVE
//   Carrier Admin → OWNER · Dispatcher → TRAFFIC_MANAGER · Driver → DRIVER (new) · Consignee → CONSIGNEE (new)
// ACCOUNTS_PAYABLE (shipper) and ACCOUNTS (carrier) keep their current access. There is no Super Admin: the app
// has no platform tenant, and each company's admin manages its own users.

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
  'consignee.view_assigned_shipments',
  'consignee.confirm_delivery',
  'driver.manage',
  'driver.view_assigned_trips',
  'driver.update_assigned_trip',
  'user.manage',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

/** Roles of the field apps. Their users can never reach the shipper or carrier desks. */
export const PORTAL_ROLES = ['DRIVER', 'CONSIGNEE'] as const;
export const isPortalRole = (role: string) => (PORTAL_ROLES as readonly string[]).includes(role);

const SHIPPER_DESK: Permission[] = [
  'shipment.view',
  'shipment.create',
  'shipment.update',
  'shipment.assign_consignee',
  'trip.view',
  'consignee.view',
  'consignee.create',
  'consignee.update',
];
const CARRIER_OPS: Permission[] = [
  'trip.view',
  'trip.assign_driver',
  'trip.update_status',
  'trip.report_exception',
  'pod.upload',
  'driver.manage',
];

/** Permissions per company type and role. A carrier user holding several roles gets the union. */
export const ROLE_PERMISSIONS: Record<'SHIPPER' | 'CARRIER', Record<string, readonly Permission[]>> = {
  SHIPPER: {
    LOGISTICS_HEAD: [...SHIPPER_DESK, 'user.manage'],
    APPROVER: SHIPPER_DESK,
    BOOKING_EXECUTIVE: SHIPPER_DESK,
    ACCOUNTS_PAYABLE: SHIPPER_DESK,
    CONSIGNEE: ['consignee.view_assigned_shipments', 'consignee.confirm_delivery'],
  },
  CARRIER: {
    OWNER: [...CARRIER_OPS, 'user.manage'],
    TRAFFIC_MANAGER: CARRIER_OPS,
    ACCOUNTS: ['trip.view'],
    DRIVER: ['driver.view_assigned_trips', 'driver.update_assigned_trip', 'trip.report_exception', 'pod.upload'],
  },
};

/** Every permission the roles give, for one company type. */
export function permissionsFor(companyType: 'SHIPPER' | 'CARRIER', roles: string[]): Permission[] {
  const map = ROLE_PERMISSIONS[companyType] ?? {};
  return Array.from(new Set(roles.flatMap((r) => map[r] ?? [])));
}

/** Prisma filter for desk users only (driver and consignee logins are managed from their master records). */
export const INTERNAL_USER = { role: { notIn: [...PORTAL_ROLES] } };
