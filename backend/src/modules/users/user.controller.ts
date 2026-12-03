import { asyncHandler } from '../../utils/async-handler';
import { actorOf, bodyOf, companyOf } from '../../utils/request.utils';
import * as userService from './user.service';

export const list = asyncHandler(async (req, res) => {
  res.json(await userService.listUsers(companyOf(req)));
});

export const invite = asyncHandler(async (req, res) => {
  res.status(201).json(await userService.inviteUser(companyOf(req), actorOf(req).id, bodyOf(req)));
});

export const update = asyncHandler(async (req, res) => {
  res.json(await userService.updateUser(companyOf(req), actorOf(req).id, req.params.id, bodyOf(req)));
});

export const reinvite = asyncHandler(async (req, res) => {
  res.json(await userService.reinviteUser(companyOf(req), actorOf(req).id, req.params.id));
});
