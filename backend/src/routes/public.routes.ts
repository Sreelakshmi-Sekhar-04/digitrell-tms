import { Router } from 'express';
import { authRouter } from '../modules/auth/auth.routes';
import { driverChatRouter } from '../modules/driver-chat/driver-chat.routes';
import { invitesRouter } from '../modules/users/invite.routes';

/** Routes open without a session: login, invite acceptance and the driver chat (checked by its own link token). */
export const publicRoutes = Router();
publicRoutes.use('/auth', authRouter);
publicRoutes.use('/invites', invitesRouter);
publicRoutes.use('/driver-chat', driverChatRouter);
