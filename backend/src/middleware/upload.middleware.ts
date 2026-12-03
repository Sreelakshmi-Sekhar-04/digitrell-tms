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
