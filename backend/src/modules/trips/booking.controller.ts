import { asyncHandler } from '../../utils/async-handler';
import { bodyOf, companyOf, userOf } from '../../utils/request.utils';
import * as bookingService from './booking.service';
import * as availability from './availability.service';

export const laneInfo = asyncHandler(async (req, res) => {
  const q = req.query;
  res.json(
    await bookingService.laneInfo(companyOf(req), {
      pickupAddressId: String(q.pickupAddressId ?? ''),
      dropAddressId: String(q.dropAddressId ?? ''),
      truckType: String(q.truckType ?? ''),
      pickupDate: String(q.pickupDate ?? ''),
      budget: q.budget == null ? undefined : String(q.budget),
    }),
  );
});

export const preview = asyncHandler(async (req, res) => {
  res.json(await bookingService.previewBooking(companyOf(req), bodyOf(req)));
});

export const create = asyncHandler(async (req, res) => {
  res.status(201).json(await bookingService.createBooking(companyOf(req), userOf(req).id, bodyOf(req)));
});

export const recent = asyncHandler(async (req, res) => {
  res.json(await bookingService.recentBookings(companyOf(req)));
});

export const contracts = asyncHandler(async (req, res) => {
  res.json(await availability.activeContracts(companyOf(req)));
});

const one = (v: unknown) => (v == null ? undefined : String(Array.isArray(v) ? v[0] : v));

export const routeAvailability = asyncHandler(async (req, res) => {
  const q = req.query;
  res.json(
    await availability.routeAvailability(companyOf(req), {
      mode: one(q.mode),
      pickupAddressId: one(q.pickupAddressId),
      dropAddressId: one(q.dropAddressId),
      carrierIds: one(q.carrierIds),
      pickupDate: one(q.pickupDate),
      truckType: one(q.truckType),
      bodyType: one(q.bodyType),
      weightTonnes: one(q.weightTonnes),
    }),
  );
});
