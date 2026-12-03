import { Router } from 'express';
import * as assistantController from './assistant.controller';

/** The shipper chat assistant (answers from the shipper's own data; prepares bookings the user confirms). */
export const assistantRouter = Router();

assistantRouter.post('/messages', assistantController.send);
assistantRouter.post('/messages/stream', assistantController.stream);
assistantRouter.get('/conversations', assistantController.conversations);
assistantRouter.get('/conversations/:id', assistantController.conversation);
/** The user's decision on something the assistant prepared (for example a booking). */
assistantRouter.post('/actions/:id/confirm', assistantController.confirmAction);
assistantRouter.post('/actions/:id/cancel', assistantController.cancelAction);
