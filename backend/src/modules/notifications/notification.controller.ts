import { asyncHandler } from '../../utils/async-handler';
import { companyOf, userOf } from '../../utils/request.utils';
import * as notificationService from './notification.service';

export const list = asyncHandler(async (req, res) => {
  res.json(await notificationService.listNotifications(userOf(req).id, companyOf(req)));
});

export const readAll = asyncHandler(async (req, res) => {
  res.json(await notificationService.markAllRead(userOf(req).id, companyOf(req)));
});

export const read = asyncHandler(async (req, res) => {
  res.json(await notificationService.markRead(userOf(req).id, companyOf(req), req.params.id));
});
