import { asyncHandler } from '../../utils/async-handler';
import { bodyOf } from '../../utils/request.utils';
import { parseLogin } from './auth.validation';
import * as authService from './auth.service';

export const login = asyncHandler(async (req, res) => {
  const { email, password } = parseLogin(bodyOf(req));
  res.json(await authService.login(email, password));
});

export const me = asyncHandler(async (req, res) => {
  res.json({ user: req.user });
});

export const logout = asyncHandler(async (req, res) => {
  await authService.logout(req.sessionToken);
  res.status(204).end();
});
