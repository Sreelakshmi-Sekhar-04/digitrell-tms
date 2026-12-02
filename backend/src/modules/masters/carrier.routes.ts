import { Router } from 'express';
import { requireRole } from '../../middleware/auth.middleware';
import * as carrierController from './carrier.controller';

/**
 * Carrier master. Carriers are their own companies (carrier module), shared across shippers; each
 * shipper keeps its own record of the carriers it works with (ShipperCarrier): contact person,
 * GSTIN, notes and whether it is in use. A carrier not yet on DigitRell is recorded as INVITED
 * until it joins.
 */
export const carriersRouter = Router();
const logisticsHead = requireRole('LOGISTICS_HEAD');

carriersRouter.get('/', carrierController.list);
carriersRouter.get('/:id', carrierController.get);
carriersRouter.post('/', logisticsHead, carrierController.add);
carriersRouter.patch('/:id', logisticsHead, carrierController.update);
