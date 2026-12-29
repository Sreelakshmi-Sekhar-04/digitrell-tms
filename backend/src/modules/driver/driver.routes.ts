import { Router } from 'express';
import { uploadSingle } from '../../middleware/upload.middleware';
import * as controller from './driver.controller';
import * as money from './driver-money.controller';
import * as profile from './driver-profile.controller';

/** Driver app API (`/api/driver`), behind requireAuth + requireDriver: only the signed-in driver's own trips, money and details. */
export const driverRouter = Router();

const podUpload = uploadSingle('photo', 5 * 1024 * 1024, 'That photo is over 5 MB. Take a smaller photo.');
const receiptUpload = uploadSingle('receipt', 5 * 1024 * 1024, 'That photo is over 5 MB. Take a smaller photo.');

driverRouter.get('/trips', controller.list);
driverRouter.get('/trips/:id', controller.detail);
driverRouter.get('/calendar', controller.calendar);
driverRouter.post('/trips/:id/events', controller.event);
driverRouter.post('/trips/:id/delivery-code', controller.resendCode);
driverRouter.post('/trips/:id/delivered', controller.delivered);
driverRouter.post('/trips/:id/problem', controller.problem);
driverRouter.post('/trips/:id/pod', podUpload, controller.pod);
driverRouter.post('/trips/:id/ack', controller.ack);
// Own documents: the LR (no freight) and the POD photo of this driver's own trip
driverRouter.get('/trips/:id/lr', controller.lr);
driverRouter.get('/trips/:id/pod/photo', controller.podPhoto);

// Money: allowance, own advances, expenses with receipts (wait for the carrier), settlements
driverRouter.get('/earnings', money.earningsMonth);
driverRouter.get('/settlements', money.settlements);
driverRouter.get('/history', money.history);
driverRouter.get('/expenses', money.allExpenses);
driverRouter.get('/trips/:id/expenses', money.tripExpenses);
driverRouter.post('/trips/:id/expenses', receiptUpload, money.addExpense);
driverRouter.delete('/expenses/:id', money.withdrawExpense);
driverRouter.get('/expenses/:id/receipt', money.receipt);

// Profile, licence photo and UPI change request (the carrier approves it)
driverRouter.get('/profile', profile.get);
driverRouter.post('/profile/upi', profile.requestUpi);
driverRouter.post('/profile/licence', podUpload, profile.licence);

// Leave requests (the carrier approves)
driverRouter.get('/leaves', profile.listLeaves);
driverRouter.post('/leaves', profile.requestLeave);
driverRouter.post('/leaves/:id/cancel', profile.cancelLeave);
