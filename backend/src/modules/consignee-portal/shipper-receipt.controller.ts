import { asyncHandler } from '../../utils/async-handler';
import { actorOf, bodyOf, companyOf } from '../../utils/request.utils';
import { notFound } from '../../errors/http-error';
import { prisma } from '../../lib/prisma';
import { Validator } from '../../validation/validator';
import { parseReceipt } from './consignee-portal.validation';
import { recordReceipt, resolveDiscrepancy } from './receipt.service';
import { receiptView } from './receipt.mapper';

/** POST /api/trips/:id/receipt: a shipper user records the receipt for a consignee (permission delivery.record_receipt). */
export const record = asyncHandler(async (req, res) => {
  const d = parseReceipt(bodyOf(req));
  const t = await prisma.trip.findFirst({
    where: { id: req.params.id, shipperId: companyOf(req) },
    include: { materials: true, confirmation: true },
  });
  if (!t) throw notFound('That shipment no longer exists.');
  const reached =
    t.status !== 'IN_TRANSIT' ||
    !!(await prisma.auditLog.findFirst({
      where: { tripId: t.id, action: 'TRACK_REACHED_DROP' },
      select: { id: true },
    }));
  const row = await recordReceipt(t, d, actorOf(req), true, reached);
  res.status(201).json({ receipt: receiptView(row) });
});

/** POST /api/trips/:id/receipt/resolve {note}: settle an open discrepancy (permission delivery.resolve_discrepancy). */
export const resolve = asyncHandler(async (req, res) => {
  const v = new Validator(bodyOf(req));
  const note = v.text('note', 'how it was resolved', { required: true, max: 400 })!;
  v.done();
  await resolveDiscrepancy(req.params.id, companyOf(req), actorOf(req).id, note);
  res.json({ ok: true });
});
