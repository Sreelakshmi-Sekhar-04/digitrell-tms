import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import { HttpError } from '../errors/http-error';

/**
 * Accepts one file in memory under form field `field`. A file over `maxBytes` becomes a 400
 * FILE_TOO_LARGE with `tooLargeMessage`; any other upload error goes to the error middleware.
 */
export function uploadSingle(field: string, maxBytes: number, tooLargeMessage: string) {
  const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: maxBytes, files: 1 } }).single(field);
  return (req: Request, res: Response, next: NextFunction) =>
    upload(req, res, (err) => {
      if (!err) return next();
      if ((err as { code?: string }).code === 'LIMIT_FILE_SIZE')
        return next(new HttpError(400, 'FILE_TOO_LARGE', tooLargeMessage));
      next(err);
    });
}

/**
 * Accepts up to `maxFiles` files in memory under form field `field` (repeat the field for several files).
 * Same error mapping as uploadSingle.
 */
export function uploadMany(field: string, maxBytes: number, maxFiles: number, tooLargeMessage: string, alias?: string) {
  const m = multer({ storage: multer.memoryStorage(), limits: { fileSize: maxBytes, files: maxFiles } });
  // `alias` is an older single-file field name; its file is added to req.files in order.
  const upload = alias
    ? m.fields([
        { name: field, maxCount: maxFiles },
        { name: alias, maxCount: 1 },
      ])
    : m.array(field, maxFiles);
  return (req: Request, res: Response, next: NextFunction) =>
    upload(req, res, (err) => {
      if (!err) {
        if (!Array.isArray(req.files) && req.files) {
          const g = req.files as Record<string, Express.Multer.File[]>;
          req.files = [...(g[field] ?? []), ...(alias ? (g[alias] ?? []) : [])];
        }
        return next();
      }
      const code = (err as { code?: string }).code;
      if (code === 'LIMIT_FILE_SIZE') return next(new HttpError(400, 'FILE_TOO_LARGE', tooLargeMessage));
      if (code === 'LIMIT_FILE_COUNT' || code === 'LIMIT_UNEXPECTED_FILE')
        return next(new HttpError(400, 'TOO_MANY_FILES', `Upload at most ${maxFiles} pages at a time.`));
      next(err);
    });
}
