import { asyncHandler } from '../../utils/async-handler';
import { companyOf } from '../../utils/request.utils';
import { prisma } from '../../lib/prisma';
import { notFound } from '../../errors/http-error';
import { sendTripFile } from './trip-file.service';

/** A driver or consignee photo of one of the shipper's own shipments. */
export const shipperFile = asyncHandler(async (req, res) => {
  const trip = await prisma.trip.findFirst({
    where: { id: req.params.id, shipperId: companyOf(req) },
    select: { id: true },
  });
  if (!trip) throw notFound('That shipment no longer exists.');
  await sendTripFile(res, trip.id, req.params.fileId);
});

/** The same for the carrier: only the driver's issue photos of its own loads (receipt photos go to the shipper). */
export const carrierFile = asyncHandler(async (req, res) => {
  const trip = await prisma.trip.findFirst({
    where: { id: req.params.id, carrierId: companyOf(req) },
    select: { id: true },
  });
  if (!trip) throw notFound('That shipment no longer exists.');
  await sendTripFile(res, trip.id, req.params.fileId, ['DRIVER_ISSUE']);
});
