import type { Request } from 'express';
import { asyncHandler } from '../../utils/async-handler';
import { bodyOf } from '../../utils/request.utils';
import type { DriverCtx } from './driver.service';
import * as v from './driver.validation';
import * as profile from './driver-profile.service';
import * as leave from './driver-leave.service';

const ctxOf = (req: Request): DriverCtx => ({
  actorId: req.user!.id,
  name: req.user!.name,
  carrierId: req.user!.companyId,
  driverId: req.user!.driverId!,
  channel: 'APP',
});

export const get = asyncHandler(async (req, res) => {
  res.json({ profile: await profile.profile(ctxOf(req)) });
});
export const requestUpi = asyncHandler(async (req, res) => {
  res.json(await profile.requestUpi(ctxOf(req), v.parseUpi(bodyOf(req))));
});
/** multipart: photo (JPG, PNG, WebP or PDF, up to 5 MB). */
export const licence = asyncHandler(async (req, res) => {
  const { file, ext } = v.readReceipt(req.file);
  res.json(await profile.uploadLicence(ctxOf(req), file, ext));
});

export const listLeaves = asyncHandler(async (req, res) => {
  res.json(await leave.listLeaves(ctxOf(req)));
});
export const requestLeave = asyncHandler(async (req, res) => {
  res.status(201).json(await leave.requestLeave(ctxOf(req), v.parseLeaveRequest(bodyOf(req))));
});
export const cancelLeave = asyncHandler(async (req, res) => {
  res.json(await leave.cancelRequest(ctxOf(req), req.params.id));
});
