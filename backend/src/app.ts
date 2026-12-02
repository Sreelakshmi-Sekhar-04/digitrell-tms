import express from 'express';
import cors from 'cors';
import { errorHandler } from './middleware/error.middleware';
import { securityHeaders } from './middleware/security-headers.middleware';
import { apiRoutes } from './routes';
import { env } from './config/env';

/** Builds the Express app (kept separate from server.ts so tests can import it). Routes live in ./routes. */
export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(cors(env.corsOrigins.length ? { origin: env.corsOrigins } : undefined));
  app.use(securityHeaders);
  app.use(express.json({ limit: '1mb' }));

  app.get('/health', (_req, res) => res.json({ status: 'ok' }));
  app.use('/api', apiRoutes);

  app.use(errorHandler);
  return app;
}
