import { Router } from 'express';
import { requirePermission } from '../../middleware/auth.middleware';
import { uploadSingle } from '../../middleware/upload.middleware';
import { TRIP_FILE_MAX } from '../documents/trip-file.service';
import * as controller from './consignee-portal.controller';

/**
 * Consignee portal API (`/api/consignee`), behind requireAuth + requireConsignee. Only shipments whose receiving
 * party is the signed-in consignee; any other id answers 404.
 */
export const consigneePortalRouter = Router();

const canView = requirePermission('shipment.view');
const canConfirm = requirePermission('consignee.confirm_delivery');
const upload = uploadSingle('file', TRIP_FILE_MAX, 'That file is over 5 MB. Choose a smaller photo or PDF.');

consigneePortalRouter.get('/home', canView, controller.home);
consigneePortalRouter.get('/shipments', canView, controller.shipments);
consigneePortalRouter.get('/shipments/:id', canView, controller.shipment);
consigneePortalRouter.post('/shipments/:id/ready', canConfirm, controller.ready);
consigneePortalRouter.post('/shipments/:id/receipt', canConfirm, controller.receipt);
consigneePortalRouter.post('/shipments/:id/files', canConfirm, upload, controller.addFile);
consigneePortalRouter.get('/shipments/:id/files/:fileId', canView, controller.file);
consigneePortalRouter.get('/shipments/:id/pod/photo', canView, controller.podPhoto);
consigneePortalRouter.get('/profile', controller.profile);
