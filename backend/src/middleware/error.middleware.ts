import { Prisma } from '@prisma/client';
import type { NextFunction, Request, Response } from 'express';
import { HttpError, notFound } from '../errors/http-error';
import { redactPath } from '../utils/redact-path';

const INTERNAL = { code: 'INTERNAL', message: 'Something went wrong on our side. Please try again.' };
const BAD_JSON = { code: 'BAD_JSON', message: 'The request body is not valid JSON.' };

const BAD_URL = { code: 'BAD_URL', message: 'This link is not valid. Check that you copied all of it.' };

/** Any /api path no router handled. */
export function notFoundHandler(_req: Request, _res: Response, next: NextFunction) {
  next(notFound('No such API route.'));
}

/** Turns every thrown error into the API error shape `{ error: { code, message, fields? } }`. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  if (err instanceof HttpError) {
    const { code, message, fields } = err;
    res.status(err.status).json({ error: { code, message, ...(fields ? { fields } : {}) } });
    return;
  }
  if (err instanceof SyntaxError && 'body' in err) {
    res.status(400).json({ error: BAD_JSON });
    return;
  }
  // A path Express cannot decode (a stray %): its error text holds the raw segment, maybe a token. Not logged.
  if (err instanceof URIError) {
    res.status(400).json({ error: BAD_URL });
    return;
  }
  // A Prisma validation error prints the query arguments (a token or other input): log its name only.
  const detail = err instanceof Prisma.PrismaClientValidationError ? err.name : err;
  console.error(`[${req.method} ${redactPath(req.path)}] user=${req.user?.id ?? '-'}`, detail);
  res.status(500).json({ error: INTERNAL });
}
