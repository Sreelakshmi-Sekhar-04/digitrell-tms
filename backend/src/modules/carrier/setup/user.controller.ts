import { asyncHandler } from '../../../utils/async-handler';
import { actorOf, bodyOf, companyOf } from '../../../utils/request.utils';
import { parseNewUser, parseUserUpdate } from './user.validation';
import * as userService from './user.service';

export const list = asyncHandler(async (req, res) => {
  res.json({ users: await userService.listUsers(companyOf(req)) });
});

export const invite = asyncHandler(async (req, res) => {
  const input = parseNewUser(bodyOf(req));
  res.status(201).json(await userService.inviteUser(companyOf(req), actorOf(req).id, input));
});

export const update = asyncHandler(async (req, res) => {
  const companyId = companyOf(req);
  const target = await userService.loadUser(req.params.id, companyId);
  const { data, roles } = parseUserUpdate(bodyOf(req), target);
  res.json({ user: await userService.updateUser(companyId, actorOf(req).id, target, data, roles) });
});
