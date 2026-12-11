import type { NextFunction, Request, Response } from 'express';
import type { Company, Consignee, Driver, User } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { forbidden, unauthorized } from '../errors/http-error';
import type { AuthUser } from '../types/auth.types';
import { rolesOf } from '../utils/carrier.utils';
import { isPortalRole, permissionsOf, type Permission } from '../constants/permission.constants';

type SessionRow = User & { company: Company; driver: Driver | null; consignee: Consignee | null };

/**
 * A portal login works only while its master record is linked and active: deactivating the driver or
 * consignee (or the user) ends access on the very next request.
 */
export function portalLinkActive(u: SessionRow) {
  if (u.role === 'DRIVER') return !!u.driver && u.driver.isActive && u.driver.carrierId === u.companyId;
  if (u.role === 'CONSIGNEE') return !!u.consignee && u.consignee.isActive && u.consignee.shipperId === u.companyId;
  return true;
}

/** Requires a valid `Authorization: Bearer <token>` session. */
export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  try {
    const header = req.header('authorization') || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    if (!token) return next(unauthorized());
    const session = await prisma.session.findUnique({
      where: { token },
      include: { user: { include: { company: true, driver: true, consignee: true } } },
    });
    if (!session || session.expiresAt < new Date() || !session.user.isActive || !portalLinkActive(session.user)) {
      if (session) await prisma.session.delete({ where: { id: session.id } }).catch(() => undefined);
      return next(unauthorized('Your session has ended. Please sign in again.'));
    }
    req.user = sessionUser(session.user);
    req.sessionToken = token;
    next();
  } catch (err) {
    next(err);
  }
}

/** Allows only internal users of a shipper company (never the consignee portal). */
export function requireShipper(req: Request, _res: Response, next: NextFunction) {
  if (req.user?.portal !== 'SHIPPER') return next(forbidden('This part of the app is for shipper users.'));
  next();
}

/** Allows only internal users of a carrier company: the carrier desk (never the driver portal). */
export function requireCarrier(req: Request, _res: Response, next: NextFunction) {
  if (req.user?.portal !== 'CARRIER') return next(forbidden('This part of the app is for carrier users.'));
  next();
}

/** Allows only driver-portal users. */
export function requireDriver(req: Request, _res: Response, next: NextFunction) {
  if (req.user?.portal !== 'DRIVER' || !req.user.driverId)
    return next(forbidden('This part of the app is for drivers.'));
  next();
}

/** Allows only consignee-portal users. */
export function requireConsignee(req: Request, _res: Response, next: NextFunction) {
  if (req.user?.portal !== 'CONSIGNEE' || !req.user.consigneeId)
    return next(forbidden('This part of the app is for consignees.'));
  next();
}

/** Allows a user holding any of the given permissions (constants/permission.constants.ts). */
export function requirePermission(perms: Permission | Permission[], message = 'Your role cannot do this.') {
  const list = Array.isArray(perms) ? perms : [perms];
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user || !list.some((p) => req.user!.permissions.includes(p))) return next(forbidden(message));
    next();
  };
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
  const portal = isPortalRole(u.role) ? u.role : u.company.type;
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
    portal,
    permissions: permissionsOf(roles),
    driverId: portal === 'DRIVER' ? u.driverId : null,
    consigneeId: portal === 'CONSIGNEE' ? u.consigneeId : null,
  };
}
