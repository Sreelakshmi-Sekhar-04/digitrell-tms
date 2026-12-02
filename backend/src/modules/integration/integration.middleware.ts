import type { NextFunction, Request, Response } from 'express';
import { env } from '../../config/env';
import { HttpError } from '../../errors/http-error';

/** Integration calls carry a shared key in the `X-Integration-Key` header. */
export function requireKey(req: Request, _res: Response, next: NextFunction) {
  const key = env.integrationKey;
  if (!key || req.header('x-integration-key') !== key) {
    return next(new HttpError(401, 'UNAUTHENTICATED', 'Integration key missing or wrong.'));
  }
  next();
}
