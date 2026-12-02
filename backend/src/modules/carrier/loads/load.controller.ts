import { asyncHandler } from '../../../utils/async-handler';
import { bodyOf, companyOf, userOf } from '../../../utils/request.utils';
import { acceptOffer, declineOffer } from '../../tender/tender.service';
import { getHome } from './home.service';
import * as loadService from './load.service';
import { parseDecline } from './load.validation';

export const list = asyncHandler(async (req, res) => {
  res.json(await loadService.listLoads(companyOf(req), String(req.query.group ?? 'all'), String(req.query.q ?? '')));
});

export const detail = asyncHandler(async (req, res) => {
  res.json(await loadService.getLoadDetail(companyOf(req), req.params.id));
});

/** Accept the offer at the contract rate. No body: the amount is never taken from the request. */
export const accept = asyncHandler(async (req, res) => {
  const carrierId = companyOf(req);
  await loadService.loadFor(req.params.id, carrierId);
  await acceptOffer(req.params.id, carrierId, userOf(req).id);
  res.json({ ok: true });
});

/** Pass on the offer (optional reason); the shipper's list moves on to the next carrier. */
export const decline = asyncHandler(async (req, res) => {
  const carrierId = companyOf(req);
  await loadService.loadFor(req.params.id, carrierId);
  const reason = parseDecline(bodyOf(req));
  await declineOffer(req.params.id, carrierId, userOf(req).id, reason);
  res.json({ ok: true });
});

export const home = asyncHandler(async (req, res) => {
  res.json(await getHome(companyOf(req), userOf(req).roles.includes('OWNER')));
});
