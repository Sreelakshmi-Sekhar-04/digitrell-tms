import { Router } from 'express';
import { asyncHandler } from '../../utils/async-handler';
import { listVehicleTypes } from './vehicle-type.service';

/** Truck and body type lists for dropdowns; any signed-in user (shipper or carrier). */
export const vehicleTypesRouter = Router();

vehicleTypesRouter.get(
  '/',
  asyncHandler(async (_req, res) => {
    res.json(await listVehicleTypes());
  }),
);
