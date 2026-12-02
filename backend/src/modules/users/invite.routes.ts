import { Router } from 'express';
import * as inviteController from './invite.controller';

/** Public: an invited user opens their one-time link and sets a password. */
export const invitesRouter = Router();

invitesRouter.get('/:token', inviteController.get);
invitesRouter.post('/:token', inviteController.accept);
