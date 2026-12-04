import { asyncHandler } from '../../../utils/async-handler';
import { actorOf, bodyOf, companyOf } from '../../../utils/request.utils';
import { cancelAdvance, giveAdvance, money, reverseAdvance } from '../execution/advance.service';
import * as loadService from './load.service';
import { parseAdvance, parseAdvanceReason, parseReversal } from './load.validation';

/** The "Trip money" block: cap, what is available, the advances and who may act on each. */
export const tripMoney = asyncHandler(async (req, res) => {
  res.json(await money(req.params.id, companyOf(req), actorOf(req)));
});

export const give = asyncHandler(async (req, res) => {
  const carrierId = companyOf(req);
  await loadService.loadFor(req.params.id, carrierId);
  res.json({ ok: true, ...(await giveAdvance(req.params.id, carrierId, actorOf(req), parseAdvance(bodyOf(req)))) });
});

export const cancel = asyncHandler(async (req, res) => {
  const reason = parseAdvanceReason(bodyOf(req));
  res.json({ ok: true, ...(await cancelAdvance(req.params.id, companyOf(req), actorOf(req), reason)) });
});

export const reverse = asyncHandler(async (req, res) => {
  const input = parseReversal(bodyOf(req));
  res.json({ ok: true, ...(await reverseAdvance(req.params.id, companyOf(req), actorOf(req), input)) });
});
