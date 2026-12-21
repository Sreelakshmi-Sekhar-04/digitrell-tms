import { asyncHandler } from '../../../utils/async-handler';
import { actorOf, bodyOf, companyOf, userOf } from '../../../utils/request.utils';
import { acceptContractRate, counterOffer, submitQuote } from '../../tender/carrier-quote.service';
import { acceptOffer, declineOffer } from '../../tender/tender.service';
import { getHome } from './home.service';
import * as loadService from './load.service';
import { parseCounter, parseDecline, parseQuote } from './load.validation';

export const list = asyncHandler(async (req, res) => {
  res.json(await loadService.listLoads(companyOf(req), String(req.query.group ?? 'all'), String(req.query.q ?? '')));
});

export const detail = asyncHandler(async (req, res) => {
  res.json(await loadService.getLoadDetail(companyOf(req), req.params.id));
});

/**
 * Accept at the contract rate. No body: the amount is never taken from the request. On a BROADCAST trip the
 * acceptance is a quote at that rate (the shipper still awards); otherwise it awards at once.
 */
export const accept = asyncHandler(async (req, res) => {
  const carrierId = companyOf(req);
  const t = await loadService.loadFor(req.params.id, carrierId);
  if (t.sourcingMode === 'BROADCAST') await acceptContractRate(req.params.id, carrierId, userOf(req).id);
  else await acceptOffer(req.params.id, carrierId, userOf(req).id);
  res.json({ ok: true });
});

/** Price a broadcast quote request (carriers without a contract rate; contract carriers accept theirs). */
export const quote = asyncHandler(async (req, res) => {
  const carrierId = companyOf(req);
  await loadService.loadFor(req.params.id, carrierId);
  await submitQuote(req.params.id, carrierId, userOf(req).id, parseQuote(bodyOf(req)));
  res.json({ ok: true });
});
/** Contract carrier on a broadcast request proposes its own price instead of the contract rate. */
export const counter = asyncHandler(async (req, res) => {
  const carrierId = companyOf(req);
  await loadService.loadFor(req.params.id, carrierId);
  await counterOffer(req.params.id, carrierId, userOf(req).id, parseCounter(bodyOf(req)));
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
  res.json(await getHome(companyOf(req), actorOf(req)));
});
