import { Router } from 'express';
import { uploadSingle } from '../../middleware/upload.middleware';
import { POD_MAX_FILE } from '../documents/pod-photo.service';
import * as controller from './driver-chat.controller';
import { refuseWhenDone, requireDriverLink } from './driver-chat.middleware';

/** The driver chat: no login, every route needs a live link token in the X-Driver-Link header. */
export const driverChatRouter = Router();
const podUpload = uploadSingle('photo', POD_MAX_FILE, 'That photo is over 5 MB. Upload a smaller photo or PDF.');

driverChatRouter.use(requireDriverLink);
driverChatRouter.get('/', controller.view);

// Once the POD is in, only the view still answers.
driverChatRouter.use(refuseWhenDone);
driverChatRouter.get('/lr', controller.lr);
driverChatRouter.post('/events', controller.event);
driverChatRouter.post('/delivered', controller.delivered);
driverChatRouter.post('/problems', controller.problem);
driverChatRouter.post('/pod', podUpload, controller.pod);
