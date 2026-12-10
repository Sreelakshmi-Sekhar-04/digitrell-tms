import type { SessionUser } from '@/types/auth.types';

/** Which app a user works in: the shipper desk, the carrier desk, or a field app (driver, consignee). */
export type Workspace = 'SHIPPER' | 'CARRIER' | 'DRIVER' | 'CONSIGNEE';

export function workspaceOf(user: Pick<SessionUser, 'companyType' | 'role'>): Workspace {
  if (user.role === 'DRIVER') return 'DRIVER';
  if (user.role === 'CONSIGNEE') return 'CONSIGNEE';
  return user.companyType;
}

const HOME: Record<Workspace, string> = { SHIPPER: '/', CARRIER: '/carrier', DRIVER: '/driver', CONSIGNEE: '/consignee' };

/** Where each kind of user works: shippers at `/`, carriers at `/carrier`, drivers at `/driver`, consignees at `/consignee`. */
export function homeFor(user: Pick<SessionUser, 'companyType' | 'role'>) {
  return HOME[workspaceOf(user)];
}

const under = (path: string, base: string) => path === base || path.startsWith(`${base}/`);

/** True when `path` belongs to this user's workspace. */
export function inWorkspace(user: Pick<SessionUser, 'companyType' | 'role'>, path: string) {
  const w = workspaceOf(user);
  if (w === 'SHIPPER') return !['/carrier', '/driver', '/consignee'].some((b) => under(path, b));
  return under(path, HOME[w]);
}

/** Only same-site paths are allowed as the return target. */
export function safeNext(next: string | null) {
  return next && next.startsWith('/') && !next.startsWith('//') ? next : '/';
}
