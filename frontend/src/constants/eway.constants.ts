/** E-way bill option lists. Mirror backend/src/constants/eway.constants.ts; keep both in step. */

export const EWB_UQC = [
  ['BAG', 'Bags'], ['BAL', 'Bale'], ['BDL', 'Bundles'], ['BKL', 'Buckles'], ['BOU', 'Billions of units'],
  ['BOX', 'Box'], ['BTL', 'Bottles'], ['BUN', 'Bunches'], ['CAN', 'Cans'], ['CBM', 'Cubic meters'],
  ['CCM', 'Cubic centimeters'], ['CMS', 'Centimeters'], ['CTN', 'Cartons'], ['DOZ', 'Dozens'], ['DRM', 'Drums'],
  ['GGK', 'Great gross'], ['GMS', 'Grams'], ['GRS', 'Gross'], ['GYD', 'Gross yards'], ['KGS', 'Kilograms'],
  ['KLR', 'Kilolitre'], ['KME', 'Kilometre'], ['LTR', 'Litres'], ['MLT', 'Millilitre'], ['MTR', 'Meters'],
  ['MTS', 'Metric tons'], ['NOS', 'Numbers'], ['PAC', 'Packs'], ['PCS', 'Pieces'], ['PRS', 'Pairs'],
  ['QTL', 'Quintal'], ['ROL', 'Rolls'], ['SET', 'Sets'], ['SQF', 'Square feet'], ['SQM', 'Square meters'],
  ['SQY', 'Square yards'], ['TBS', 'Tablets'], ['TGM', 'Ten gross'], ['THD', 'Thousands'], ['TON', 'Tonnes'],
  ['TUB', 'Tubes'], ['UGS', 'US gallons'], ['UNT', 'Units'], ['YDS', 'Yards'], ['OTH', 'Others'],
] as const;

export const EWB_DOC_TYPES = [
  ['INV', 'Tax invoice'],
  ['CHL', 'Delivery challan'],
  ['BIL', 'Bill of supply'],
  ['BOE', 'Bill of entry'],
  ['OTH', 'Others'],
] as const;

export const EWB_SUPPLY_TYPES = [
  ['O', 'Outward'],
  ['I', 'Inward'],
] as const;

export const EWB_SUB_SUPPLY_TYPES = [
  ['SUPPLY', 'Supply'],
  ['IMPORT', 'Import'],
  ['EXPORT', 'Export'],
  ['JOB_WORK', 'Job work'],
  ['FOR_OWN_USE', 'For own use'],
  ['JOB_WORK_RETURNS', 'Job work returns'],
  ['SALES_RETURN', 'Sales return'],
  ['EXHIBITION', 'Exhibition or fairs'],
  ['LINE_SALES', 'Line sales'],
  ['RECIPIENT_NOT_KNOWN', 'Recipient not known'],
  ['SKD_CKD', 'SKD or CKD'],
  ['OTHERS', 'Others'],
] as const;

export const EWB_TRANSACTION_TYPES = [
  ['REGULAR', 'Regular'],
  ['BILL_TO_SHIP_TO', 'Bill to - ship to'],
  ['BILL_FROM_DISPATCH_FROM', 'Bill from - dispatch from'],
  ['COMBINATION', 'Combination of 2 and 3'],
] as const;

/** GST slab rates in percent. */
export const EWB_GST_RATES = [0, 0.1, 0.25, 1.5, 3, 5, 12, 18, 28] as const;

/** Status of an e-way bill as the shipper sees it. */
export const EWB_STATUS_UI: Record<string, { label: string; tone: 'success' | 'neutral' | 'danger' | 'action' }> = {
  ACTIVE: { label: 'Active', tone: 'success' },
  CANCELLED: { label: 'Cancelled', tone: 'danger' },
  EXPIRED: { label: 'Expired', tone: 'neutral' },
  VOID: { label: 'Void', tone: 'neutral' },
  PENDING: { label: 'Being generated', tone: 'action' },
};

/** Where an e-way bill came from. */
export const EWB_SOURCE_LABEL: Record<string, string> = {
  GENERATED: 'Generated in DigitRell',
  FETCHED: 'Fetched from the portal',
  MANUAL: 'Entered by the carrier',
};

/** Reasons for changing the vehicle (Part-B). Mirror the backend list. */
export const EWB_VEHICLE_REASONS = [
  ['FIRST_TIME', 'First time (Part-B)'],
  ['BREAKDOWN', 'Breakdown'],
  ['TRANSHIPMENT', 'Transhipment'],
  ['OTHERS', 'Others'],
] as const;

export const EWB_CANCEL_REASONS = [
  ['DUPLICATE', 'Duplicate'],
  ['ORDER_CANCELLED', 'Order cancelled'],
  ['DATA_ENTRY_MISTAKE', 'Data entry mistake'],
  ['OTHERS', 'Others'],
] as const;

export const EWB_EXTEND_REASONS = [
  ['NATURAL_CALAMITY', 'Natural calamity'],
  ['LAW_AND_ORDER', 'Law and order situation'],
  ['TRANSSHIPMENT', 'Transshipment'],
  ['ACCIDENT', 'Accident'],
  ['OTHERS', 'Others'],
] as const;

/** Plain messages for the e-way bill error codes the carrier screens can meet. */
export const EWB_ERROR_TEXT: Record<string, string> = {
  EWB_DATA_MISSING: 'Some details are missing. Fill them in below, or ask the shipper.',
  EWB_TOTAL_MISMATCH:
    'The item values do not add up to the invoice value. Ask the shipper to correct the invoice or the tax details.',
  EWB_PROVIDER_REJECTED: 'The e-way bill system rejected this request. Read the reason below and correct it.',
  EWB_PROVIDER_TIMEOUT:
    'The e-way bill system did not answer. Nothing was created. Wait a minute and try again.',
  EWB_IN_PROGRESS: 'This invoice is already being processed. Wait a moment and refresh.',
  EWB_ALREADY_ACTIVE: 'This e-way bill is already active on a shipment.',
  EWB_CANCEL_WINDOW_CLOSED:
    'It is too late to cancel this e-way bill (24 hours have passed). It will expire on its own.',
  EWB_EXTEND_WINDOW: 'Validity can be extended only from 8 hours before expiry to 8 hours after.',
  EWB_PROVIDER_ERROR: 'The e-way bill system had a problem. Try again shortly.',
  EWB_PROVIDER_AUTH: 'The e-way bill connection needs attention. Contact support.',
};
