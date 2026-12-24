import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.middleware';
import * as authController from './auth.controller';

export const authRouter = Router();

authRouter.post('/login', authController.login);
authRouter.get('/me', requireAuth, authController.me);
authRouter.post('/logout', requireAuth, authController.logout);
authRouter.post('/change-password', requireAuth, authController.changePassword);
