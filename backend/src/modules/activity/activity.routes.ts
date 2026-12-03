import { Router } from 'express';
import * as activityController from './activity.controller';

/**
 * Read-only activity log for the shipper's company: every agent action and human decision
 * (BRD §6 "logged with who, when and why"). Entries can't be edited or deleted.
 */
export const activityRouter = Router();

activityRouter.get('/', activityController.list);
activityRouter.get('/export.csv', activityController.exportCsv);
