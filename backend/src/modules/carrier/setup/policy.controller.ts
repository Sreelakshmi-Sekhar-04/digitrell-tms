import { asyncHandler } from '../../../utils/async-handler';
import { actorOf, bodyOf, companyOf } from '../../../utils/request.utils';
import { parsePolicy } from './policy.validation';
import * as policyService from './policy.service';

export const get = asyncHandler(async (req, res) => {
  res.json({ policy: await policyService.policyView(companyOf(req)) });
});

export const update = asyncHandler(async (req, res) => {
  const companyId = companyOf(req);
  const userId = actorOf(req).id;
  const current = await policyService.getCarrierPolicy(companyId);
  const data = await parsePolicy(bodyOf(req), userId, current.autonomy, (id) =>
    policyService.isActiveUser(companyId, id),
  );
  res.json({ policy: await policyService.updateCarrierPolicy(companyId, userId, current, data) });
});
