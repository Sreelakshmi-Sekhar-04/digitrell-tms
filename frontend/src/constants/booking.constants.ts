import type { BookingForm } from '@/types/booking.types';
import { istDate } from '@/utils/date.utils';

export const DRAFT_KEY = 'dtms.bookingDraft';

export const EMPTY_BOOKING: BookingForm = {
  pickupAddressId: '',
  dropAddressId: '',
  pickupDate: istDate(1),
  reportingAt: '',
  deliveryOrderNo: '',
  truckType: '',
  material: '',
  weightTonnes: '',
  receiverName: '',
  receiverPhone: '',
  notes: '',
};
