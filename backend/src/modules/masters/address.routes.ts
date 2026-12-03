import { Router } from 'express';
import * as addressController from './address.controller';

// Booking executives can manage addresses too: they need them to book.
export const addressesRouter = Router();

addressesRouter.get('/', addressController.list);
addressesRouter.post('/', addressController.create);
addressesRouter.patch('/:id', addressController.update);
