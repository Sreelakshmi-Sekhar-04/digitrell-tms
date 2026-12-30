import express, { Router } from 'express';
import { ipRateLimit } from '../platform/platform.ratelimit';
import { bodyError, receive, tokenGuard } from './webhook.controller';

/** Mounted in app.ts before the global JSON parser: it has its own small one, and only parses after the token matches. */
export const watiWebhookRouter = Router();

watiWebhookRouter.post(
  '/:token',
  ipRateLimit(600, 60_000),
  tokenGuard,
  express.json({ limit: '256kb', verify: (req, _res, buf) => void ((req as { rawBody?: Buffer }).rawBody = buf) }),
  receive,
);
watiWebhookRouter.use(bodyError);
