import { asyncHandler } from '../../utils/async-handler';
import { bodyOf, userOf } from '../../utils/request.utils';
import * as profileService from './profile.service';

export const getMessages = asyncHandler(async (req, res) => {
  res.json(await profileService.getMessages(userOf(req).id));
});

export const updateMessages = asyncHandler(async (req, res) => {
  res.json(await profileService.updateMessages(userOf(req).id, bodyOf(req)));
});
