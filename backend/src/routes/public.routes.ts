import { Router } from 'express';
import { authRouter } from '../modules/auth/auth.routes';
import { invitesRouter } from '../modules/users/invite.routes';
import { deliveryLinkRouter } from '../modules/trips/delivery-link.routes';

/** Routes open without a session: login, invite acceptance, and the consignee's one-time delivery link. */
export const publicRoutes = Router();
publicRoutes.use('/auth', authRouter);
publicRoutes.use('/invites', invitesRouter);
publicRoutes.use('/delivery-links', deliveryLinkRouter);
