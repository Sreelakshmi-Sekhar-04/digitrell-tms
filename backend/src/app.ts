import express from 'express';
import cors from 'cors';
import { errorHandler } from './middleware/error.middleware';
import { securityHeaders } from './middleware/security-headers.middleware';
import { apiRoutes } from './routes';
import { env } from './config/env';
import { watiWebhookRouter } from './modules/whatsapp/webhook.routes';

/** Builds the Express app (kept separate from server.ts so tests can import it). Routes live in ./routes. */
export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  // /api/platform uses a cookie session, so it needs credentialed CORS for the named web origin(s) only (any origin in
  // development, where SameSite=Strict still holds). Every other route keeps the open, credential-less setting.
  const platformCors = cors({ origin: env.corsOrigins.length ? env.corsOrigins : !env.isProduction, credentials: true });
  const generalCors = cors(env.corsOrigins.length ? { origin: env.corsOrigins } : undefined);
  app.use((req, res, next) => (req.path.startsWith('/api/platform') ? platformCors(req, res, next) : generalCors(req, res, next)));
  app.use(securityHeaders);
  // Wati webhook: before the global parser, with its own 256kb one.
  app.use('/api/webhooks/wati', watiWebhookRouter);
  app.use(express.json({ limit: '1mb' }));

  app.get('/health', (_req, res) => res.json({ status: 'ok' }));
  app.use('/api', apiRoutes);

  app.use(errorHandler);
  return app;
}
