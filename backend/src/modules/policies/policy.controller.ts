import { asyncHandler } from '../../utils/async-handler';
import { bodyOf, companyOf, userOf } from '../../utils/request.utils';
import * as policyService from './policy.service';

export const get = asyncHandler(async (req, res) => {
  res.json(await policyService.getPolicyView(companyOf(req)));
});

export const update = asyncHandler(async (req, res) => {
  res.json(await policyService.updatePolicy(companyOf(req), userOf(req).id, bodyOf(req)));
});
