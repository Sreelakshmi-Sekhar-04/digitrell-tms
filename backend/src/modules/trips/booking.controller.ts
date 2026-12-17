import { asyncHandler } from '../../utils/async-handler';
import { bodyOf, companyOf, userOf } from '../../utils/request.utils';
import * as bookingService from './booking.service';
import * as availability from './availability.service';
import * as templates from './booking-templates.service';
import * as slots from './booking-slots.service';

const one = (v: unknown) => (v == null ? undefined : String(Array.isArray(v) ? v[0] : v));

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
  const limit = Number(one(req.query.limit));
  res.json(
    await bookingService.recentBookings(companyOf(req), {
      q: one(req.query.q)?.slice(0, 80),
      limit: Number.isFinite(limit) && limit > 0 ? limit : undefined,
    }),
  );
});

export const suggestions = asyncHandler(async (req, res) => {
  res.json(await templates.bookingSuggestions(companyOf(req)));
});

export const contracts = asyncHandler(async (req, res) => {
  res.json(await availability.activeContracts(companyOf(req)));
});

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

/** GET /bookings/slots?pickupAddressId=&date=YYYY-MM-DD: the pickup slots of that day, and later days with a free one. */
export const pickupSlots = asyncHandler(async (req, res) => {
  res.json(await slots.pickupSlots(companyOf(req), String(req.query.pickupAddressId ?? ''), String(req.query.date ?? '')));
});
