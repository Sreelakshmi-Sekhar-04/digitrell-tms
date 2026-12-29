import type { NextFunction, Request, Response } from 'express';
import { HttpError } from '../../errors/http-error';

/** Small fixed-window limiter per IP, in memory (per API instance). Capped so it cannot grow without bound. */
export function ipRateLimit(max: number, windowMs: number, maxKeys = 10_000) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  return (req: Request, _res: Response, next: NextFunction) => {
    const now = Date.now();
    const key = req.ip || 'unknown';
    let h = hits.get(key);
    if (!h || h.resetAt <= now) {
      if (hits.size >= maxKeys) for (const [k, v] of hits) if (v.resetAt <= now || hits.size >= maxKeys) hits.delete(k);
      h = { count: 0, resetAt: now + windowMs };
      hits.set(key, h);
    }
    if (++h.count > max) return next(new HttpError(429, 'TOO_MANY_REQUESTS', 'Too many sign-in requests. Wait a minute and try again.'));
    next();
  };
}
