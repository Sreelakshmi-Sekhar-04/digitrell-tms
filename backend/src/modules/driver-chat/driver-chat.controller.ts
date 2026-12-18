import { asyncHandler } from '../../utils/async-handler';
import { bodyOf } from '../../utils/request.utils';
import { lrHtml } from '../documents/lr.service';
import { driverOf } from './driver-chat.middleware';
import * as driverChat from './driver-chat.service';
import * as v from './driver-chat.validation';

/** The trip as the driver sees it, with the next step. */
export const view = asyncHandler(async (_req, res) => {
  const { trip, driver } = driverOf(res);
  res.json(await driverChat.driverChatView(trip, driver));
});

/** Printable LR of the link's trip. */
export const lr = asyncHandler(async (_req, res) => {
  res.type('html').send(await lrHtml(driverOf(res).trip.id));
});

/** Reached pickup, Loaded (with the expected arrival), Location or Reached drop. */
export const event = asyncHandler(async (req, res) => {
  const { token, trip } = driverOf(res);
  res.json(await driverChat.driverEvent(token, trip.id, v.parseDriverEvent(bodyOf(req))));
});

/** Quantity delivered: good and damaged. Refused when the carrier has already entered it. */
export const delivered = asyncHandler(async (req, res) => {
  const { token, trip } = driverOf(res);
  res.json(await driverChat.driverDelivered(token, trip.id, v.parseDriverDelivery(bodyOf(req))));
});

/** A problem on the road; the carrier proposes the fix. */
export const problem = asyncHandler(async (req, res) => {
  const { token, trip } = driverOf(res);
  res.json(await driverChat.driverProblem(token, trip.id, v.parseDriverProblem(bodyOf(req))));
});

/** Photo of the signed LR. */
export const pod = asyncHandler(async (req, res) => {
  const { token, trip } = driverOf(res);
  res.json(await driverChat.driverPod(token, trip.id, v.parseDriverPod(req.file, bodyOf(req))));
});
