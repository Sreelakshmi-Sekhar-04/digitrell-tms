import { asyncHandler } from '../../utils/async-handler';
import { userOf } from '../../utils/request.utils';
import { companySummary } from './carrier.service';

export const me = asyncHandler(async (req, res) => {
  const user = userOf(req);
  res.json({ user, company: await companySummary(user.companyId) });
});
