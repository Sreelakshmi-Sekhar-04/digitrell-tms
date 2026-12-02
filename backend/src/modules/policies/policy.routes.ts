import { Router } from 'express';
import { requireRole } from '../../middleware/auth.middleware';
import * as policyController from './policy.controller';

export const policiesRouter = Router();

policiesRouter.get('/', policyController.get);
policiesRouter.put('/', requireRole('LOGISTICS_HEAD'), policyController.update);
