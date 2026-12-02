import { asyncHandler } from '../../utils/async-handler';
import { bodyOf } from '../../utils/request.utils';
import * as service from './integration.service';
import * as v from './integration.validation';

export const quote = asyncHandler(async (req, res) => {
  await service.answerOffer(v.parseQuote(bodyOf(req)));
  res.json({ ok: true });
});

export const expireQuotes = asyncHandler(async (req, res) => {
  res.json({ ok: true, expired: await service.expireQuotes(req.params.number) });
});

export const ageAward = asyncHandler(async (req, res) => {
  await service.ageAward(req.params.number);
  res.json({ ok: true });
});

export const truck = asyncHandler(async (req, res) => {
  await service.confirmTruck(req.params.number, v.parseTruck(bodyOf(req)));
  res.json({ ok: true });
});

export const event = asyncHandler(async (req, res) => {
  await service.recordTracking(req.params.number, v.parseEvent(bodyOf(req)));
  res.json({ ok: true });
});

export const delivered = asyncHandler(async (req, res) => {
  await service.confirmDelivery(req.params.number, v.parseDelivered(bodyOf(req)));
  res.json({ ok: true });
});

export const pod = asyncHandler(async (req, res) => {
  await service.receivePod(req.params.number, v.parsePod(bodyOf(req)));
  res.json({ ok: true });
});

export const claimResponse = asyncHandler(async (req, res) => {
  const claim = await service.findClaim(req.params.number);
  await service.respondToClaim(claim.id, v.parseClaimResponse(bodyOf(req)));
  res.json({ ok: true });
});

export const invoice = asyncHandler(async (req, res) => {
  await service.raiseInvoice(req.params.number, v.parseInvoice(bodyOf(req)));
  res.json({ ok: true });
});

export const exception = asyncHandler(async (req, res) => {
  const exceptionId = await service.reportTripException(req.params.number, v.parseException(bodyOf(req)));
  res.json({ ok: true, exceptionId });
});

export const proposal = asyncHandler(async (req, res) => {
  await service.proposeExceptionFix(req.params.id, v.parseProposal(req.body));
  res.json({ ok: true });
});

export const resolve = asyncHandler(async (req, res) => {
  await service.resolveExceptionFix(req.params.id, v.parseResolve(bodyOf(req)));
  res.json({ ok: true });
});
