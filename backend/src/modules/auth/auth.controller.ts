import { asyncHandler } from '../../utils/async-handler';
import { bodyOf } from '../../utils/request.utils';
import { parseChangePassword, parseLogin } from './auth.validation';
import * as authService from './auth.service';

export const login = asyncHandler(async (req, res) => {
  const { email, phone, password } = parseLogin(bodyOf(req));
  res.json(await authService.login(email, password, phone));
});

export const me = asyncHandler(async (req, res) => {
  res.json({ user: req.user });
});

export const logout = asyncHandler(async (req, res) => {
  await authService.logout(req.sessionToken);
  res.status(204).end();
});

export const changePassword = asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = parseChangePassword(bodyOf(req));
  res.json(await authService.changePassword(req.user!.id, req.sessionToken, currentPassword, newPassword));
});
