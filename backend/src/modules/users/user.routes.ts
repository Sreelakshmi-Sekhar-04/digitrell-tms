import { Router } from 'express';
import { requireRole } from '../../middleware/auth.middleware';
import * as userController from './user.controller';

export const usersRouter = Router();
const logisticsHead = requireRole('LOGISTICS_HEAD');

usersRouter.get('/', userController.list);
usersRouter.post('/', logisticsHead, userController.invite);
usersRouter.patch('/:id', logisticsHead, userController.update);
usersRouter.post('/:id/invite', logisticsHead, userController.reinvite);
