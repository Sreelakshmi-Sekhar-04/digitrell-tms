import { Router } from 'express';
import * as notificationController from './notification.controller';

/** The shipper bell: each user sees only their own notifications, within their company. */
export const notificationsRouter = Router();

notificationsRouter.get('/', notificationController.list);
notificationsRouter.post('/read-all', notificationController.readAll);
notificationsRouter.post('/:id/read', notificationController.read);
