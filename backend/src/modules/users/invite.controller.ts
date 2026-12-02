import { asyncHandler } from '../../utils/async-handler';
import { bodyOf } from '../../utils/request.utils';
import * as inviteService from './invite.service';

export const get = asyncHandler(async (req, res) => {
  res.json(await inviteService.getInvite(req.params.token));
});

export const accept = asyncHandler(async (req, res) => {
  res.json(await inviteService.acceptInvite(req.params.token, bodyOf(req)));
});
