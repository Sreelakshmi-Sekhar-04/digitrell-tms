import type { NextFunction, Request, Response } from 'express';
import type { Company, User } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { forbidden, unauthorized } from '../errors/http-error';
import type { AuthUser } from '../types/auth.types';
import { rolesOf } from '../utils/carrier.utils';
import { DRIVER_ROLE } from '../constants/carrier.constants';

/** Requires a valid `Authorization: Bearer <token>` session. */
export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  try {
    const header = req.header('authorization') || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    if (!token) return next(unauthorized());
    const session = await prisma.session.findUnique({
      where: { token },
      include: { user: { include: { company: true, driver: { select: { isActive: true, carrierId: true } } } } },
    });
    // A driver login works only while its Driver record is active and still in the same carrier: checked on every request.
    const du = session?.user;
    const driverGone = !!du && du.role === DRIVER_ROLE && (!du.driver || !du.driver.isActive || du.driver.carrierId !== du.companyId);
    // A company suspended by DigitRell staff (docs/admin) loses every session.
    const suspended = du?.company.status === 'SUSPENDED';
    if (!session || session.expiresAt < new Date() || !session.user.isActive || driverGone || suspended) {
      if (session) await prisma.session.delete({ where: { id: session.id } }).catch(() => undefined);
      return next(unauthorized('Your session has ended. Please sign in again.'));
    }
    const u = session.user;
    req.user = sessionUser(u);
    req.sessionToken = token;
    next();
  } catch (err) {
    next(err);
  }
}

/** Allows only users of a shipper company (this module is shipper-only). */
export function requireShipper(req: Request, _res: Response, next: NextFunction) {
  if (req.user?.companyType !== 'SHIPPER') return next(forbidden('This part of the app is for shipper users.'));
  next();
}

/** Allows only users of a carrier company (the carrier desk). A driver login is a carrier user but never reaches the desk. */
export function requireCarrier(req: Request, _res: Response, next: NextFunction) {
  if (req.user?.companyType !== 'CARRIER') return next(forbidden('This part of the app is for carrier users.'));
  if (req.user.roles.includes(DRIVER_ROLE)) return next(forbidden('Drivers use the driver app.'));
  next();
}

/** Allows only a driver login (a DRIVER user linked to a Driver record). */
export function requireDriver(req: Request, _res: Response, next: NextFunction) {
  if (req.user?.companyType !== 'CARRIER' || req.user.role !== DRIVER_ROLE || !req.user.driverId)
    return next(forbidden('This part of the app is for drivers.'));
  next();
}

/** Allows a carrier user holding any of the given roles (main role or an extra one). */
export function requireCarrierRole(roles: string[], message = 'Your role cannot do this. Ask your owner.') {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user || !req.user.roles.some((r) => roles.includes(r))) return next(forbidden(message));
    next();
  };
}

/** Allows only the given roles (checked after requireAuth). */
export function requireRole(...roles: string[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return next(forbidden('Only the logistics head can change this. Ask them to make the change.'));
    }
    next();
  };
}

/** The user as the web app sees it (never includes the password hash or invite token). */
export function sessionUser(u: User & { company: Company }): AuthUser {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    roles: rolesOf(u),
    companyId: u.companyId,
    companyName: u.company.name,
    companyType: u.company.type,
    approvalLimit: u.approvalLimit != null ? Number(u.approvalLimit.toString()) : null,
    ...(u.driverId ? { driverId: u.driverId } : {}),
  };
}
