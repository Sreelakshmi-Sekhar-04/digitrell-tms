import type { NextFunction, Request, Response } from 'express';
import type { Company, User } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { forbidden, unauthorized } from '../errors/http-error';
import type { AuthUser } from '../types/auth.types';
import { rolesOf } from '../utils/carrier.utils';
import { isPortalRole, permissionsFor, type Permission } from '../constants/permission.constants';

/** Requires a valid `Authorization: Bearer <token>` session. */
export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  try {
    const header = req.header('authorization') || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    if (!token) return next(unauthorized());
    const session = await prisma.session.findUnique({
      where: { token },
      include: { user: { include: { company: true } } },
    });
    if (!session || session.expiresAt < new Date() || !session.user.isActive) {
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

/** True for a driver or consignee login (field apps), which never reaches the shipper or carrier desks. */
export const isPortalUser = (u: AuthUser | undefined) => !!u && u.roles.some(isPortalRole);

/** Allows only internal users of a shipper company (the shipper desk; consignee logins are refused). */
export function requireShipper(req: Request, _res: Response, next: NextFunction) {
  if (req.user?.companyType !== 'SHIPPER' || isPortalUser(req.user))
    return next(forbidden('This part of the app is for shipper users.'));
  next();
}

/** Allows only internal users of a carrier company (the carrier desk; driver logins are refused). */
export function requireCarrier(req: Request, _res: Response, next: NextFunction) {
  if (req.user?.companyType !== 'CARRIER' || isPortalUser(req.user))
    return next(forbidden('This part of the app is for carrier users.'));
  next();
}

/** Allows a user holding any of the given permissions (checked after requireAuth). */
export function requirePermission(...perms: Permission[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user || !perms.some((p) => req.user!.permissions.includes(p)))
      return next(forbidden('Your role cannot do this.'));
    next();
  };
}

/**
 * The driver app: a DRIVER login of a carrier, linked to an active Driver record. Checked on every request, so
 * deactivating the driver or revoking the login ends access at once. Sets req.driverId for record scope.
 */
export async function requireDriver(req: Request, _res: Response, next: NextFunction) {
  try {
    const u = req.user;
    if (!u || u.companyType !== 'CARRIER' || u.role !== 'DRIVER')
      return next(forbidden('This part of the app is for drivers.'));
    const driver = await prisma.driver.findFirst({
      where: { userId: u.id, carrierId: u.companyId },
      select: { id: true, isActive: true },
    });
    if (!driver || !driver.isActive) return next(forbidden('Your driver access is not active. Contact your dispatcher.'));
    req.driverId = driver.id;
    next();
  } catch (err) {
    next(err);
  }
}

/**
 * The consignee app: a CONSIGNEE login of a shipper, linked to an active Consignee with login access. Checked on
 * every request. Sets req.consigneeId for record scope.
 */
export async function requireConsignee(req: Request, _res: Response, next: NextFunction) {
  try {
    const u = req.user;
    if (!u || u.companyType !== 'SHIPPER' || u.role !== 'CONSIGNEE')
      return next(forbidden('This part of the app is for consignees.'));
    const c = await prisma.consignee.findFirst({
      where: { userId: u.id, companyId: u.companyId },
      select: { id: true, isActive: true, loginEnabled: true },
    });
    if (!c || !c.isActive || !c.loginEnabled)
      return next(forbidden('Your consignee access is not active. Contact the shipper.'));
    req.consigneeId = c.id;
    next();
  } catch (err) {
    next(err);
  }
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
  const roles = rolesOf(u);
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    role: u.role,
    roles,
    companyId: u.companyId,
    companyName: u.company.name,
    companyType: u.company.type,
    approvalLimit: u.approvalLimit != null ? Number(u.approvalLimit.toString()) : null,
    permissions: permissionsFor(u.company.type, roles),
  };
}
