import { createHash } from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { prisma } from '../../lib/prisma';
import { forbidden, unauthorized } from '../../errors/http-error';
import { PLATFORM_IDLE_MINUTES, type PlatformRole } from './platform.constants';
import type { PlatformStaff } from './platform.types';
import './platform.types';
import { readPlatformCookie } from './platform.cookie';

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

/**
 * Requires a DigitRell staff session (the `dtms_admin` httpOnly cookie), looked up by the token's SHA-256 in
 * PlatformSession only, so a tenant token is never accepted here (and a staff token is never found by requireAuth).
 * With roles given, the staff member must hold one of them.
 */
export function requirePlatform(...roles: PlatformRole[]) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      const token = readPlatformCookie(req);
      if (!token) return next(unauthorized());
      const tokenHash = hashToken(token);
      const session = await prisma.platformSession.findUnique({ where: { tokenHash }, include: { platformUser: true } });
      const now = Date.now();
      const idle = !!session && session.lastSeenAt.getTime() < now - PLATFORM_IDLE_MINUTES * 60_000;
      if (!session || session.expiresAt.getTime() < now || idle || !session.platformUser.isActive) {
        if (session) await prisma.platformSession.delete({ where: { id: session.id } }).catch(() => undefined);
        return next(unauthorized('Your admin session has ended. Please sign in again.'));
      }
      // Idle timer: touch at most once a minute so every request is not a write.
      if (session.lastSeenAt.getTime() < now - 60_000)
        await prisma.platformSession.update({ where: { id: session.id }, data: { lastSeenAt: new Date(now) } }).catch(() => undefined);
      req.platformUser = staffView(session.platformUser);
      req.platformTokenHash = tokenHash;
      if (roles.length && !roles.includes(req.platformUser.role)) return next(forbidden('Your staff role cannot do this. Ask a platform admin.'));
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function staffView(u: { id: string; email: string; name: string; role: string }): PlatformStaff {
  return { id: u.id, email: u.email, name: u.name, role: u.role as PlatformRole };
}
