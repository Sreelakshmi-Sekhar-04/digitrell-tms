import { Router } from 'express';
import { authRouter } from '../modules/auth/auth.routes';
import { invitesRouter } from '../modules/users/invite.routes';

/** Routes open without a session: login and invite acceptance. */
export const publicRoutes = Router();
publicRoutes.use('/auth', authRouter);
publicRoutes.use('/invites', invitesRouter);
