import { asyncHandler } from '../../utils/async-handler';
import { companyOf } from '../../utils/request.utils';
import { prisma } from '../../lib/prisma';
import { notFound } from '../../errors/http-error';
import { sendTripFile } from './trip-file.service';
import { sendPodPage } from './pod-page.service';

/** A driver or consignee photo of one of the shipper's own shipments. */
export const shipperFile = asyncHandler(async (req, res) => {
  const trip = await prisma.trip.findFirst({
    where: { id: req.params.id, shipperId: companyOf(req) },
    select: { id: true },
  });
  if (!trip) throw notFound('That shipment no longer exists.');
  // A page of one of the trip's PODs (it belongs to a POD document of this trip), else a portal photo.
  const docs = await prisma.document.findMany({ where: { tripId: trip.id, kind: 'POD' }, select: { id: true } });
  const isPage = await prisma.fileUpload.count({
    where: { id: req.params.fileId, ownerType: 'POD_PAGE', ownerId: { in: docs.map((d) => d.id) } },
  });
  if (isPage) return sendPodPage(res, trip.id, req.params.fileId);
  await sendTripFile(res, trip.id, req.params.fileId);
});

/** The same for the carrier: only the driver's issue photos of its own loads (receipt photos go to the shipper). */
export const carrierFile = asyncHandler(async (req, res) => {
  const trip = await prisma.trip.findFirst({
    where: { id: req.params.id, carrierId: companyOf(req) },
    select: { id: true },
  });
  if (!trip) throw notFound('That shipment no longer exists.');
  // A POD page (any POD of the load) or a driver's issue / milestone photo.
  const isPage = await prisma.fileUpload.count({
    where: { id: req.params.fileId, ownerType: 'POD_PAGE' },
  });
  if (isPage) return sendPodPage(res, trip.id, req.params.fileId);
  await sendTripFile(res, trip.id, req.params.fileId, ['DRIVER_ISSUE', 'EVENT']);
});
