import { asyncHandler } from '../../../utils/async-handler';
import { actorOf, companyOf } from '../../../utils/request.utils';
import { createDriverLink, driverLinkStatus, revokeDriverLink } from '../../driver-chat/driver-link.service';
import * as loadService from './load.service';

// ---------- Driver chat link: one trip, one driver, no login ----------

/** Whether a link can be sent, and the live link's dates. */
export const status = asyncHandler(async (req, res) => {
  const carrierId = companyOf(req);
  await loadService.loadFor(req.params.id, carrierId);
  res.json(await driverLinkStatus(req.params.id, carrierId));
});

/** Send a new link (earlier ones end). The path is returned once and is not stored. */
export const create = asyncHandler(async (req, res) => {
  const carrierId = companyOf(req);
  await loadService.loadFor(req.params.id, carrierId);
  res.status(201).json(await createDriverLink(req.params.id, carrierId, actorOf(req)));
});

/** Cancel the live link. */
export const cancel = asyncHandler(async (req, res) => {
  const carrierId = companyOf(req);
  await loadService.loadFor(req.params.id, carrierId);
  await revokeDriverLink(req.params.id, carrierId, actorOf(req));
  res.status(204).end();
});
