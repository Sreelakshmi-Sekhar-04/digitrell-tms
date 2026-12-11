import { Router } from 'express';
import { requirePermission } from '../../middleware/auth.middleware';
import * as controller from './consignee.controller';

/** Consignee master (`/api/consignees`, shipper workspace). Permissions from constants/permission.constants.ts. */
export const consigneesRouter = Router();

const canView = requirePermission('consignee.view', 'Your role cannot see consignees.');
const canCreate = requirePermission('consignee.create', 'Your role cannot add consignees.');
const canUpdate = requirePermission('consignee.update', 'Your role cannot change consignees.');
const canManageAccess = requirePermission(
  'consignee.manage_access',
  'Only the logistics head or an approver can give or remove consignee portal access.',
);

consigneesRouter.get('/', canView, controller.list);
consigneesRouter.post('/', canCreate, controller.create);
consigneesRouter.get('/:id', canView, controller.detail);
consigneesRouter.patch('/:id', canUpdate, controller.update);
consigneesRouter.post('/:id/access', canManageAccess, controller.grantAccess);
consigneesRouter.delete('/:id/access/:userId', canManageAccess, controller.revokeAccess);
consigneesRouter.post('/:id/locations', canUpdate, controller.addLocation);
consigneesRouter.patch('/:id/locations/:itemId', canUpdate, controller.updateLocation);
consigneesRouter.delete('/:id/locations/:itemId', canUpdate, controller.deactivateLocation);
consigneesRouter.post('/:id/contacts', canUpdate, controller.addContact);
consigneesRouter.patch('/:id/contacts/:itemId', canUpdate, controller.updateContact);
consigneesRouter.delete('/:id/contacts/:itemId', canUpdate, controller.deactivateContact);
