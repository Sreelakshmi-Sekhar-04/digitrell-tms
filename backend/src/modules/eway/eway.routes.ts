import { Router } from 'express';
import { requireCarrierRole } from '../../middleware/auth.middleware';
import * as c from './eway.controller';

/** E-way bills of a load: `/api/carrier/loads/:id/eway`. W = owner or traffic manager; reads are open to every carrier role. */
export const ewayRouter = Router({ mergeParams: true });

const canWrite = requireCarrierRole(['OWNER', 'TRAFFIC_MANAGER'], 'Only the owner or traffic manager can work on e-way bills.');

ewayRouter.get('/', c.list);
ewayRouter.get('/invoices/:invoiceId/preview', canWrite, c.preview);
ewayRouter.post('/invoices/:invoiceId/generate', canWrite, c.generate);
ewayRouter.post('/request-data', canWrite, c.requestData);
ewayRouter.post('/fetch', canWrite, c.fetchExisting);
ewayRouter.post('/manual', canWrite, c.manual);
ewayRouter.post('/consolidate', canWrite, c.consolidate);
ewayRouter.get('/consolidated/:cid/print', c.printCons);
ewayRouter.post('/:ewbId/vehicle', canWrite, c.vehicle);
ewayRouter.post('/:ewbId/cancel', canWrite, c.cancel);
ewayRouter.post('/:ewbId/extend', canWrite, c.extend);
ewayRouter.get('/:ewbId/print', c.print);
