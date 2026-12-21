import { Router, type NextFunction, type Request, type Response } from 'express';
import * as assistantController from './assistant.controller';
import { attachmentHandlers } from './attachments';
import { transcribeHandlers, voiceStatus } from './voice';

/**
 * The chat assistant for both workspaces. One router; the toolset and system prompt come from the signed-in
 * user's company type (assistant.toolsets.ts). It is mounted twice (shipper.routes.ts and carrier.routes.ts)
 * at /api/assistant behind requireAuth, and each mount only serves its own company type.
 */
const assistantRouter = Router();

assistantRouter.post('/messages', assistantController.send);
assistantRouter.post('/messages/stream', assistantController.stream);
/** A file to attach to the next message (POD photo): multipart field `file`, 201 { id, name, size, mimeType }. */
assistantRouter.post('/attachments', ...attachmentHandlers);
/** Voice input: whether it is set up, and speech to text (multipart field `audio`, 200 { text, language? }). */
assistantRouter.get('/voice', voiceStatus);
assistantRouter.post('/transcribe', ...transcribeHandlers);
assistantRouter.get('/conversations', assistantController.conversations);
assistantRouter.get('/conversations/:id', assistantController.conversation);
/** The user's decision on something the assistant prepared (for example a booking). */
assistantRouter.post('/actions/:id/confirm', assistantController.confirmAction);
assistantRouter.post('/actions/:id/switch', assistantController.switchAction);
assistantRouter.post('/actions/:id/cancel', assistantController.cancelAction);
/** Guided booking (click-first chat): the grouped form, and its answers prepared as a card (nothing is booked). */
assistantRouter.get('/guide/booking-form', assistantController.guidedBookingForm);
/** Past shipments to repeat matching ?q= (reference, place, truck, goods, carrier); never cancelled or rejected ones. */
assistantRouter.get('/guide/booking-templates', assistantController.guidedBookingTemplates);
/** Past bookings between ?pickup= and ?drop= (the form's labels), to fill material, weight and usual time with one tap. */
assistantRouter.get('/guide/route-templates', assistantController.guidedRouteTemplates);
assistantRouter.get('/guide/booking-carriers', assistantController.guidedBookingCarriers);
/** The shipper's active contracts, and who runs a route with a free truck (the same services as /bookings/contracts and /bookings/route-availability). */
assistantRouter.get('/guide/booking-contracts', assistantController.guidedBookingContracts);
assistantRouter.get('/guide/route-availability', assistantController.guidedRouteAvailability);
assistantRouter.post('/guide/booking', assistantController.guidedBooking);
/** Guided action (carrier): a tapped option prepared by its action as a card (same roles and rules); nothing changes yet. */
assistantRouter.post('/guide/action', assistantController.guidedAction);

/** Serves the assistant to one company type and lets every other request fall through to the next module. */
const assistantFor = (type: 'SHIPPER' | 'CARRIER') => (req: Request, res: Response, next: NextFunction) =>
  req.user?.companyType === type ? assistantRouter(req, res, next) : next();

export const shipperAssistant = assistantFor('SHIPPER');
export const carrierAssistant = assistantFor('CARRIER');
