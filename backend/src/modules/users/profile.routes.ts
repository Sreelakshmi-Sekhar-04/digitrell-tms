import { Router } from 'express';
import * as profileController from './profile.controller';

/** "My messages": each person's email updates: language, quiet hours and which updates they get. */
export const profileRouter = Router();

profileRouter.get('/messages', profileController.getMessages);
profileRouter.put('/messages', profileController.updateMessages);
