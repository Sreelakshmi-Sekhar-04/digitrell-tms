import type { BookingForm, MaterialRow, WeightUnit } from '@/types/booking.types';
import { istDate } from '@/utils/date.utils';

export const DRAFT_KEY = 'dtms.bookingDraft';
/** One draft per user: it holds receiver names and phones, which the next user of this browser must not see. */
export const draftKey = (userId: string) => `${DRAFT_KEY}:${userId}`;

export const EMPTY_BOOKING: BookingForm = {
  pickupAddressId: '',
  dropAddressId: '',
  pickupDate: istDate(1),
  reportingAt: '',
  autoTime: '',
  autoCarrierId: '',
  declinedCarrierId: '',
  expectedDeliveryAt: '',
  deliveryOrderNo: '',
  truckType: '',
  bodyType: '',
  materials: [
    {
      name: '',
      packageQty: '',
      packageUnit: '',
      length: '',
      width: '',
      height: '',
      dimUnit: 'cm',
      weightKg: '',
      invoiceNo: '',
      invoiceDate: '',
      invoiceValue: '',
    },
  ],
  oversized: false,
  weight: '',
  weightUnit: 't',
  receiverName: '',
  receiverPhone: '',
  notes: '',
  deliveryType: 'DOOR',
  freightTerms: '',
  riskType: '',
  insuranceNote: '',
  budget: '',
  sourcingMode: '',
  carrierIds: [],
  quoteWindowHours: '',
};

/** Weight units on the shipment form, with how many tonnes one unit is. */
export const WEIGHT_UNITS: { value: WeightUnit; label: string; tonnes: number }[] = [
  { value: 't', label: 'tonnes', tonnes: 1 },
  { value: 'kg', label: 'kg', tonnes: 0.001 },
  { value: 'lb', label: 'pounds', tonnes: 0.00045359237 },
];

/** The heaviest cargo a shipment accepts (the API checks the same limit). */
export const MAX_WEIGHT_TONNES = 60;

/** Example weight shown in the empty field, per unit. */
export const WEIGHT_PLACEHOLDER: Record<WeightUnit, string> = { t: 'e.g. 14', kg: 'e.g. 14000', lb: 'e.g. 30000' };

/** A new, empty material row. */
export const emptyMaterial = (): MaterialRow => ({
  name: '',
  packageQty: '',
  packageUnit: '',
  length: '',
  width: '',
  height: '',
  dimUnit: 'cm',
  weightKg: '',
  invoiceNo: '',
  invoiceDate: '',
  invoiceValue: '',
  hsnCode: '',
  uqc: '',
  quantity: '',
  taxableValue: '',
  gstSlab: '',
  cgstRate: '',
  sgstRate: '',
  igstRate: '',
  cessRate: '',
  cgstAmount: '',
  sgstAmount: '',
  igstAmount: '',
  cessAmount: '',
  docType: '',
  supplyType: '',
  subSupplyType: '',
  transactionType: '',
});

/** Mirrors the API lists (backend/src/constants/master.constants.ts); keep both in step. */
export const PACKAGE_UNITS = [
  'Cartons',
  'Boxes',
  'Cases',
  'Bags',
  'Sacks',
  'Pallets',
  'Drums',
  'Barrels',
  'Bundles',
  'Pieces',
  'Rolls',
  'Reels',
  'Crates',
  'Coils',
] as const;
export const DIMENSION_UNITS = ['cm', 'm', 'ft'] as const;

/** Limits the API checks the same way (backend/src/modules/trips/trip.constants.ts). */
export const MAX_MATERIALS = 10;
export const MAX_MATERIAL_NAME = 80;
export const MAX_PACKAGE_QTY = 100000;
