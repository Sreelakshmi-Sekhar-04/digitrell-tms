import path from 'path';

const isProduction = process.env.NODE_ENV === 'production';
const list = (v?: string) =>
  (v ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

/** Every environment setting the API reads, in one place. */
export const env = {
  isProduction,
  port: Number(process.env.PORT) || 4000,
  /** Comma-separated web app origins; required in production, any origin in development. */
  corsOrigins: list(process.env.CORS_ORIGIN),
  uploadDir: process.env.UPLOAD_DIR || path.resolve(process.cwd(), 'uploads'),
  integrationKey: process.env.INTEGRATION_KEY || (isProduction ? '' : 'dev-integration-key'),
} as const;
