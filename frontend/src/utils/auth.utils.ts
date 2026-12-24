import type { SessionUser } from '@/types/auth.types';

/** Where each kind of company works: shippers at `/`, carriers at `/carrier`. */
export function homeFor(user: Pick<SessionUser, 'companyType'> & { role?: string }) {
  if (user.role === 'DRIVER') return '/driver';
  return user.companyType === 'CARRIER' ? '/carrier' : '/';
}

/** True when `path` belongs to the workspace of this kind of company. */
export function inWorkspace(user: Pick<SessionUser, 'companyType'> & { role?: string }, path: string) {
  const driverPath = path === '/driver' || path.startsWith('/driver/');
  if (user.role === 'DRIVER') return driverPath;
  if (driverPath) return false;
  const carrierPath = path === '/carrier' || path.startsWith('/carrier/');
  return user.companyType === 'CARRIER' ? carrierPath : !carrierPath;
}

/** Only same-site paths are allowed as the return target. */
export function safeNext(next: string | null) {
  return next && next.startsWith('/') && !next.startsWith('//') ? next : '/';
}

/** A typed sign-in is a mobile number when it has no "@" and is made of digits, spaces, dashes, brackets and an optional +. */
export function isPhoneLike(text: string) {
  const t = text.trim();
  return !t.includes('@') && /^\+?[\d\s\-()]+$/.test(t) && t.replace(/\D/g, '').length >= 10;
}

/** The body for POST /auth/login: a phone-shaped entry goes as `phone`, anything else as `email`. */
export function loginBody(identifier: string, password: string) {
  const id = identifier.trim();
  return isPhoneLike(id) ? { phone: id, password } : { email: id, password };
}
