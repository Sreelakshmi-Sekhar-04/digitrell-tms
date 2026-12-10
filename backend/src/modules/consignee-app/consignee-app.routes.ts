import { Router } from 'express';
import { requirePermission } from '../../middleware/auth.middleware';
import { uploadSingle } from '../../middleware/upload.middleware';
import { FIELD_PHOTO_MAX } from '../field-reports/field-report.service';
import * as c from './consignee-app.controller';

/**
 * Consignee app API (`/api/consignee`), mounted behind requireAuth + requireConsignee. Every route checks a permission
 * and every query is scoped to the consignee's own shipments. No rates, contracts or internal notes are returned.
 */
export const consigneeAppRouter = Router();

const view = requirePermission('consignee.view_assigned_shipments');
const confirm = requirePermission('consignee.confirm_delivery');
const photo = uploadSingle('photo', FIELD_PHOTO_MAX, 'That file is over 5 MB. Upload a smaller photo or PDF.');

consigneeAppRouter.get('/me', view, c.me);
consigneeAppRouter.get('/shipments', view, c.shipments);
consigneeAppRouter.get('/shipments/:id', view, c.shipment);
consigneeAppRouter.post('/shipments/:id/ready', confirm, c.ready);
consigneeAppRouter.post('/shipments/:id/confirm', confirm, c.confirm);
consigneeAppRouter.post('/shipments/:id/photos', confirm, photo, c.addPhoto);
consigneeAppRouter.get('/shipments/:id/photos/:photoId', view, c.photo);
