/** Why a consignee refused the delivery (or to sign the LR). Same list in frontend/src/constants/delivery.constants.ts. */
export const REFUSAL_CATEGORIES = [
  'DAMAGED',
  'WRONG_GOODS',
  'NOT_ORDERED',
  'LATE',
  'PREMISES_CLOSED',
  'OTHER',
] as const;
export const REFUSAL_CATEGORY_LABEL: Record<(typeof REFUSAL_CATEGORIES)[number], string> = {
  DAMAGED: 'Goods damaged',
  WRONG_GOODS: 'Wrong goods or quantity',
  NOT_ORDERED: 'Not ordered or not expected',
  LATE: 'Arrived too late',
  PREMISES_CLOSED: 'Premises closed or no one to receive',
  OTHER: 'Other',
};

/** The shipper's decision on a refused delivery. */
export const REFUSAL_DECISIONS = ['REDELIVER', 'RETURN', 'HOLD'] as const;
export const REFUSAL_DECISION_LABEL: Record<(typeof REFUSAL_DECISIONS)[number], string> = {
  REDELIVER: 'Deliver to the consignee again',
  RETURN: 'Return the goods to the consignor',
  HOLD: 'Hold the goods for now',
};

/** Photos per refusal or delivery confirmation. */
export const DELIVERY_PHOTO_MAX = 3;
