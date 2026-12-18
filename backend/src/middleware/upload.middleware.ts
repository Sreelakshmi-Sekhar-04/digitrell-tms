import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import { HttpError } from '../errors/http-error';

/** Text fields beside the file. The largest form (the carrier's POD) sends three short ones. */
const TEXT_LIMITS = { fields: 10, parts: 12, fieldSize: 10 * 1024 };

/** Parse errors of a broken, cut short or abandoned upload; they come from multer and busboy as plain Errors. */
const BAD_BODY =
  /^(Multipart: Boundary not found|Malformed content type|Malformed part header|Unexpected end of (form|file)|Request (aborted|closed)|Unsupported content type: .*)$/;
const isBadUpload = (err: unknown) =>
  err instanceof multer.MulterError || (err instanceof Error && BAD_BODY.test(err.message));

/**
 * Accepts one file in memory under form field `field`. A file over `maxBytes` becomes a 400
 * FILE_TOO_LARGE with `tooLargeMessage`, and a body that cannot be read or has too many parts a 400 BAD_UPLOAD.
 * Anything else is our own error and goes to the error middleware.
 */
export function uploadSingle(field: string, maxBytes: number, tooLargeMessage: string) {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { ...TEXT_LIMITS, fileSize: maxBytes, files: 1 },
  }).single(field);
  return (req: Request, res: Response, next: NextFunction) =>
    upload(req, res, (err) => {
      if (!err) return next();
      if ((err as { code?: string }).code === 'LIMIT_FILE_SIZE')
        return next(new HttpError(400, 'FILE_TOO_LARGE', tooLargeMessage));
      if (isBadUpload(err))
        return next(new HttpError(400, 'BAD_UPLOAD', 'That upload could not be read. Choose the file and try again.'));
      next(err);
    });
}
