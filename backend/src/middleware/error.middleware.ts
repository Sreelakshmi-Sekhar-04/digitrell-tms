import type { NextFunction, Request, Response } from 'express';
import { HttpError, notFound } from '../errors/http-error';

const INTERNAL = { code: 'INTERNAL', message: 'Something went wrong on our side. Please try again.' };
const BAD_JSON = { code: 'BAD_JSON', message: 'The request body is not valid JSON.' };

/** Any /api path no router handled. */
export function notFoundHandler(_req: Request, _res: Response, next: NextFunction) {
  next(notFound('No such API route.'));
}

/** Turns every thrown error into the API error shape `{ error: { code, message, fields? } }`. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  if (err instanceof HttpError) {
    const { code, message, fields, details } = err;
    res.status(err.status).json({ error: { code, message, ...(fields ? { fields } : {}), ...(details ?? {}) } });
    return;
  }
  if (err instanceof SyntaxError && 'body' in err) {
    res.status(400).json({ error: BAD_JSON });
    return;
  }
  console.error(`[${req.method} ${req.originalUrl}] user=${req.user?.id ?? '-'}`, err);
  res.status(500).json({ error: INTERNAL });
}
