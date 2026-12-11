/** An error the API reports to the client as `{ error: { code, message, fields? } }`. */
export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public fields?: Record<string, string>,
    /** Extra machine-readable details sent inside `error` (e.g. the record a duplicate matches). */
    public details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

type Fields = Record<string, string>;

export const badRequest = (message: string, fields?: Fields) =>
  new HttpError(400, 'VALIDATION_FAILED', message, fields);

export const unauthorized = (message = 'Please sign in.') => new HttpError(401, 'UNAUTHENTICATED', message);

export const forbidden = (message = 'You do not have access to this.') => new HttpError(403, 'FORBIDDEN', message);

export const notFound = (message = 'Not found.') => new HttpError(404, 'NOT_FOUND', message);

export const conflict = (message: string, fields?: Fields) => new HttpError(409, 'DUPLICATE', message, fields);
