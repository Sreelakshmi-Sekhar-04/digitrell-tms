import type { Portal, SessionUser } from '@/types/auth.types';

/** Where each portal lives: shippers at `/`, carriers at `/carrier`, drivers at `/driver`, consignees at `/consignee`. */
export const PORTAL_HOME: Record<Portal, string> = {
  SHIPPER: '/',
  CARRIER: '/carrier',
  DRIVER: '/driver',
  CONSIGNEE: '/consignee',
};

const PREFIXES = ['/carrier', '/driver', '/consignee'];
const under = (path: string, prefix: string) => path === prefix || path.startsWith(`${prefix}/`);

/** The portal a path belongs to. */
export function portalOfPath(path: string): Portal {
  if (under(path, '/carrier')) return 'CARRIER';
  if (under(path, '/driver')) return 'DRIVER';
  if (under(path, '/consignee')) return 'CONSIGNEE';
  return 'SHIPPER';
}

/** The user's portal (older sessions without one fall back to the company type). */
export const portalOf = (user: Pick<SessionUser, 'companyType'> & { portal?: Portal }): Portal =>
  user.portal ?? user.companyType;

export function homeFor(user: Pick<SessionUser, 'companyType'> & { portal?: Portal }) {
  return PORTAL_HOME[portalOf(user)];
}

/** True when `path` belongs to this user's portal. */
export function inWorkspace(user: Pick<SessionUser, 'companyType'> & { portal?: Portal }, path: string) {
  return portalOfPath(path) === portalOf(user);
}

/** True when the user's roles give this permission. Screens use it to hide what the API would refuse anyway. */
export const can = (user: Pick<SessionUser, 'permissions'> | null | undefined, permission: string) =>
  !!user?.permissions?.includes(permission);

/** Only same-site paths are allowed as the return target. */
export function safeNext(next: string | null) {
  return next && next.startsWith('/') && !next.startsWith('//') ? next : '/';
}

export { PREFIXES as PORTAL_PREFIXES };
