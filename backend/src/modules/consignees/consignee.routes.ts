import { Router } from 'express';
import { requirePermission } from '../../middleware/auth.middleware';
import * as c from './consignee.controller';

/**
 * Consignee master (`/api/consignees`), mounted behind requireAuth + requireShipper. Desk roles view, add and edit
 * consignees (they need them to book); only a user who manages users (the logistics head) gives or revokes logins.
 */
export const consigneesRouter = Router();

consigneesRouter.get('/', requirePermission('consignee.view'), c.list);
consigneesRouter.get('/:id', requirePermission('consignee.view'), c.detail);
consigneesRouter.post('/', requirePermission('consignee.create'), c.create);
consigneesRouter.patch('/:id', requirePermission('consignee.update'), c.update);
consigneesRouter.post('/:id/login', requirePermission('user.manage'), c.enableLogin);
consigneesRouter.post('/:id/login/revoke', requirePermission('user.manage'), c.revokeLogin);
