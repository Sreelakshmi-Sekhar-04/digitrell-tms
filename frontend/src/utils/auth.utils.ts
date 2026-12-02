import type { SessionUser } from '@/types/auth.types';

/** Where each kind of company works: shippers at `/`, carriers at `/carrier`. */
export function homeFor(user: Pick<SessionUser, 'companyType'>) {
  return user.companyType === 'CARRIER' ? '/carrier' : '/';
}

/** True when `path` belongs to the workspace of this kind of company. */
export function inWorkspace(user: Pick<SessionUser, 'companyType'>, path: string) {
  const carrierPath = path === '/carrier' || path.startsWith('/carrier/');
  return user.companyType === 'CARRIER' ? carrierPath : !carrierPath;
}

/** Only same-site paths are allowed as the return target. */
export function safeNext(next: string | null) {
  return next && next.startsWith('/') && !next.startsWith('//') ? next : '/';
}
