// LR (lorry receipt), POD verification and driver expense vocabularies. Change only with lead review.
// The trip status model is unchanged: LR and POD states are derived from documents (docs/portals/LR-POD-PLAN.md).

/** Copy labels printed on the LR, one page each. */
export const LR_COPY_LABELS = ['CONSIGNOR', 'CONSIGNEE', 'CARRIER', 'DRIVER', 'OFFICE'] as const;
export const LR_COPY_TEXT: Record<(typeof LR_COPY_LABELS)[number], string> = {
  CONSIGNOR: 'Consignor copy',
  CONSIGNEE: 'Consignee copy',
  CARRIER: 'Carrier copy',
  DRIVER: 'Driver copy',
  OFFICE: 'Office copy',
};

export const PACKAGE_TYPES = ['PALLETS', 'CARTONS', 'BAGS', 'DRUMS', 'BOXES', 'BUNDLES', 'OTHER'] as const;
export const WEIGHT_UNITS = ['KG', 'TONNE'] as const;

/** Freight payment type printed on the LR. */
export const FREIGHT_TYPES = ['PAID', 'TO_PAY', 'TO_BE_BILLED'] as const;
export const FREIGHT_PAYMENT_STATUSES = ['UNPAID', 'PART_PAID', 'PAID'] as const;
/** Who pays GST on the freight. Not a tax rule: the carrier picks what applies; the rate is entered, never assumed. */
export const GST_PAYERS = ['CONSIGNOR', 'CONSIGNEE', 'TRANSPORTER', 'RCM'] as const;
export const RISK_TYPES = ['OWNER_RISK', 'CARRIER_RISK'] as const;

/**
 * LR states, derived (never stored on the trip): DRAFT (details saved, no number) → GENERATED (number issued,
 * PDF available; trip Ready for pickup) → ISSUED (goods loaded under it) → POD_SUBMITTED (signed copy uploaded)
 * → POD_VERIFIED (a shipper user approved the POD).
 */
export const LR_STATES = ['DRAFT', 'GENERATED', 'ISSUED', 'POD_SUBMITTED', 'POD_VERIFIED'] as const;
export type LrState = (typeof LR_STATES)[number];

/** POD document status (Document.podStatus). Uploading never approves. */
export const POD_STATUSES = ['SUBMITTED', 'PENDING_VERIFICATION', 'APPROVED', 'REJECTED'] as const;
export type PodStatus = (typeof POD_STATUSES)[number];

/** Driver trip expense categories (DriverExpense.type). FOOD and REPAIR are kept for older rows. */
export const EXPENSE_TYPES = ['DIESEL', 'TOLL', 'LOADING', 'UNLOADING', 'PARKING', 'FOOD', 'REPAIR', 'OTHER'] as const;
export const EXPENSE_STATUSES = ['SUBMITTED', 'APPROVED', 'REJECTED'] as const;

/** Consignee GST registration types. UNREGISTERED needs no GSTIN. */
export const GST_REG_TYPES = ['REGULAR', 'COMPOSITION', 'SEZ', 'UNREGISTERED'] as const;
export const CONSIGNEE_CONTACT_ROLES = ['RECEIVING', 'ACCOUNTS', 'OTHER'] as const;
export const DRIVER_ASSOCIATION_TYPES = ['EMPLOYEE', 'CONTRACT', 'OWNER_DRIVER', 'HIRED'] as const;
