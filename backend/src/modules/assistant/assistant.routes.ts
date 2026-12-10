import { Router, type NextFunction, type Request, type Response } from 'express';
import * as assistantController from './assistant.controller';
import { attachmentHandlers } from './attachments';
import { isPortalUser } from '../../middleware/auth.middleware';

/**
 * The chat assistant for both workspaces. One router; the toolset and system prompt come from the signed-in
 * user's company type (assistant.toolsets.ts). It is mounted twice (shipper.routes.ts and carrier.routes.ts)
 * at /api/assistant behind requireAuth, and each mount only serves its own company type.
 */
const assistantRouter = Router();

assistantRouter.post('/messages', assistantController.send);
assistantRouter.post('/messages/stream', assistantController.stream);
/** A file to attach to the next message (POD photo): multipart field `file`, 201 { id, name, size, mimeType }. */
assistantRouter.post('/attachments', ...attachmentHandlers);
assistantRouter.get('/conversations', assistantController.conversations);
assistantRouter.get('/conversations/:id', assistantController.conversation);
/** The user's decision on something the assistant prepared (for example a booking). */
assistantRouter.post('/actions/:id/confirm', assistantController.confirmAction);
assistantRouter.post('/actions/:id/cancel', assistantController.cancelAction);

/** Serves the assistant to one company type and lets every other request fall through to the next module. */
const assistantFor = (type: 'SHIPPER' | 'CARRIER') => (req: Request, res: Response, next: NextFunction) =>
  // Driver and consignee logins fall through (and are refused by the carrier mount's requireCarrier).
  req.user?.companyType === type && !isPortalUser(req.user) ? assistantRouter(req, res, next) : next();

export const shipperAssistant = assistantFor('SHIPPER');
export const carrierAssistant = assistantFor('CARRIER');
