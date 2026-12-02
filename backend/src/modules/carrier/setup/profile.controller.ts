import { asyncHandler } from '../../../utils/async-handler';
import { actorOf, bodyOf, companyOf } from '../../../utils/request.utils';
import { parseLrSeries, parseProfile } from './profile.validation';
import * as profileService from './profile.service';

export const getProfile = asyncHandler(async (req, res) => {
  res.json({ profile: await profileService.profileView(companyOf(req)) });
});

export const updateProfile = asyncHandler(async (req, res) => {
  const companyId = companyOf(req);
  const data = await parseProfile(bodyOf(req), () => profileService.currentPan(companyId));
  res.json({ profile: await profileService.updateProfile(companyId, actorOf(req).id, data) });
});

export const getLrSeries = asyncHandler(async (req, res) => {
  res.json({ lrSeries: await profileService.lrSeriesView(companyOf(req)) });
});

export const saveLrSeries = asyncHandler(async (req, res) => {
  const carrierId = companyOf(req);
  const input = parseLrSeries(bodyOf(req), await profileService.lrSeriesView(carrierId));
  res.json({ lrSeries: await profileService.saveLrSeries(carrierId, actorOf(req).id, input) });
});
