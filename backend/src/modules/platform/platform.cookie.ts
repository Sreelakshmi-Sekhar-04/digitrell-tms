import type { Request, Response } from 'express';
import { env } from '../../config/env';
import { PLATFORM_SESSION_HOURS } from './platform.constants';

/** The staff session cookie: HttpOnly (script cannot read it), SameSite=Strict, Secure unless the dev flag is set, only sent to /api/platform. */
export const PLATFORM_COOKIE = 'dtms_admin';
const PATH = '/api/platform';
/** Secure unless the explicit dev flag PLATFORM_INSECURE_COOKIE=1 is set outside production. */
const secure = () => !env.platformInsecureCookie;

export function setPlatformCookie(res: Response, token: string) {
  res.cookie(PLATFORM_COOKIE, token, { httpOnly: true, sameSite: 'strict', secure: secure(), path: PATH, maxAge: PLATFORM_SESSION_HOURS * 3600_000 });
}

export function clearPlatformCookie(res: Response) {
  res.clearCookie(PLATFORM_COOKIE, { httpOnly: true, sameSite: 'strict', secure: secure(), path: PATH });
}

/** Reads the staff cookie from the Cookie header (no cookie-parser in this app). */
export function readPlatformCookie(req: Request): string {
  for (const part of (req.header('cookie') || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === PLATFORM_COOKIE) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return '';
}
