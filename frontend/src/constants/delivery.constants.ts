/** Same lists as backend/src/constants/delivery.constants.ts. */
export const REFUSAL_CATEGORIES = [
  { value: 'DAMAGED', label: 'Goods damaged' },
  { value: 'WRONG_GOODS', label: 'Wrong goods or quantity' },
  { value: 'NOT_ORDERED', label: 'Not ordered or not expected' },
  { value: 'LATE', label: 'Arrived too late' },
  { value: 'PREMISES_CLOSED', label: 'Premises closed or no one to receive' },
  { value: 'OTHER', label: 'Other' },
] as const;

export const REFUSAL_DECISIONS = [
  {
    value: 'REDELIVER',
    label: 'Deliver to the consignee again',
    help: 'The truck goes back; a new code is sent on arrival.',
  },
  {
    value: 'RETURN',
    label: 'Return the goods to the consignor',
    help: 'The consignor gets the code when the truck arrives.',
  },
  { value: 'HOLD', label: 'Hold the goods for now', help: 'The trip stays on hold; tell the carrier what to do.' },
] as const;

export const DELIVERY_PHOTO_MAX = 3;
export const DELIVERY_PHOTO_ACCEPT = 'image/jpeg,image/png,image/webp';

export const CONFIRMED_BY_LABEL: Record<string, string> = {
  OTP: 'Delivery code entered by the driver',
  CONSIGNEE_LINK: 'Confirmed by the consignee through the delivery link',
  SHIPPER: 'Confirmed by the shipper without the code',
  INTEGRATION: 'Recorded by the test tool',
};

export const PHOTO_KIND_LABEL: Record<string, string> = {
  REFUSAL: 'Refusal',
  DELIVERY: 'Driver, at delivery',
  CONSIGNEE: 'Consignee',
};
