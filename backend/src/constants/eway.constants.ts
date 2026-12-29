// E-way bill lists and limits (docs/carrier/eway-bill-design.md). Lists marked "[confirm with GSP]" follow the
// published NIC e-way bill codes and must be checked against the chosen GSP's API documentation before go-live.
import { INDIAN_STATES } from './master.constants';

/** Value above which an e-way bill is needed (Rs, including GST), interstate and the default intrastate. */
export const EWB_INTERSTATE_LIMIT = 50000;
export const EWB_DEFAULT_INTRASTATE_LIMIT = 50000;

/** Unit quantity codes (GST UQC). [confirm with GSP] */
export const EWB_UQC = [
  { code: 'BAG', label: 'Bags' },
  { code: 'BAL', label: 'Bale' },
  { code: 'BDL', label: 'Bundles' },
  { code: 'BKL', label: 'Buckles' },
  { code: 'BOU', label: 'Billions of units' },
  { code: 'BOX', label: 'Box' },
  { code: 'BTL', label: 'Bottles' },
  { code: 'BUN', label: 'Bunches' },
  { code: 'CAN', label: 'Cans' },
  { code: 'CBM', label: 'Cubic meters' },
  { code: 'CCM', label: 'Cubic centimeters' },
  { code: 'CMS', label: 'Centimeters' },
  { code: 'CTN', label: 'Cartons' },
  { code: 'DOZ', label: 'Dozens' },
  { code: 'DRM', label: 'Drums' },
  { code: 'GGK', label: 'Great gross' },
  { code: 'GMS', label: 'Grams' },
  { code: 'GRS', label: 'Gross' },
  { code: 'GYD', label: 'Gross yards' },
  { code: 'KGS', label: 'Kilograms' },
  { code: 'KLR', label: 'Kilolitre' },
  { code: 'KME', label: 'Kilometre' },
  { code: 'LTR', label: 'Litres' },
  { code: 'MLT', label: 'Millilitre' },
  { code: 'MTR', label: 'Meters' },
  { code: 'MTS', label: 'Metric tons' },
  { code: 'NOS', label: 'Numbers' },
  { code: 'PAC', label: 'Packs' },
  { code: 'PCS', label: 'Pieces' },
  { code: 'PRS', label: 'Pairs' },
  { code: 'QTL', label: 'Quintal' },
  { code: 'ROL', label: 'Rolls' },
  { code: 'SET', label: 'Sets' },
  { code: 'SQF', label: 'Square feet' },
  { code: 'SQM', label: 'Square meters' },
  { code: 'SQY', label: 'Square yards' },
  { code: 'TBS', label: 'Tablets' },
  { code: 'TGM', label: 'Ten gross' },
  { code: 'THD', label: 'Thousands' },
  { code: 'TON', label: 'Tonnes' },
  { code: 'TUB', label: 'Tubes' },
  { code: 'UGS', label: 'US gallons' },
  { code: 'UNT', label: 'Units' },
  { code: 'YDS', label: 'Yards' },
  { code: 'OTH', label: 'Others' },
] as const;

/** Document types on the e-way bill. [confirm with GSP] */
export const EWB_DOC_TYPES = [
  { code: 'INV', label: 'Tax invoice' },
  { code: 'CHL', label: 'Delivery challan' },
  { code: 'BIL', label: 'Bill of supply' },
  { code: 'BOE', label: 'Bill of entry' },
  { code: 'OTH', label: 'Others' },
] as const;

export const EWB_SUPPLY_TYPES = [
  { code: 'O', label: 'Outward' },
  { code: 'I', label: 'Inward' },
] as const;

/** [confirm with GSP] */
export const EWB_SUB_SUPPLY_TYPES = [
  { code: 'SUPPLY', label: 'Supply' },
  { code: 'IMPORT', label: 'Import' },
  { code: 'EXPORT', label: 'Export' },
  { code: 'JOB_WORK', label: 'Job work' },
  { code: 'FOR_OWN_USE', label: 'For own use' },
  { code: 'JOB_WORK_RETURNS', label: 'Job work returns' },
  { code: 'SALES_RETURN', label: 'Sales return' },
  { code: 'EXHIBITION', label: 'Exhibition or fairs' },
  { code: 'LINE_SALES', label: 'Line sales' },
  { code: 'RECIPIENT_NOT_KNOWN', label: 'Recipient not known' },
  { code: 'SKD_CKD', label: 'SKD or CKD' },
  { code: 'OTHERS', label: 'Others' },
] as const;

/** [confirm with GSP] */
export const EWB_TRANSACTION_TYPES = [
  { code: 'REGULAR', label: 'Regular' },
  { code: 'BILL_TO_SHIP_TO', label: 'Bill to - ship to' },
  { code: 'BILL_FROM_DISPATCH_FROM', label: 'Bill from - dispatch from' },
  { code: 'COMBINATION', label: 'Combination of 2 and 3' },
] as const;

/** Reasons for changing the vehicle (Part-B). [confirm with GSP] */
export const EWB_VEHICLE_REASONS = [
  { code: 'FIRST_TIME', label: 'First time (Part-B)' },
  { code: 'BREAKDOWN', label: 'Breakdown' },
  { code: 'TRANSHIPMENT', label: 'Transhipment' },
  { code: 'OTHERS', label: 'Others' },
] as const;

/** Reasons for cancelling an e-way bill. [confirm with GSP] */
export const EWB_CANCEL_REASONS = [
  { code: 'DUPLICATE', label: 'Duplicate' },
  { code: 'ORDER_CANCELLED', label: 'Order cancelled' },
  { code: 'DATA_ENTRY_MISTAKE', label: 'Data entry mistake' },
  { code: 'OTHERS', label: 'Others' },
] as const;

/** Reasons for extending validity. [confirm with GSP] */
export const EWB_EXTEND_REASONS = [
  { code: 'NATURAL_CALAMITY', label: 'Natural calamity' },
  { code: 'LAW_AND_ORDER', label: 'Law and order situation' },
  { code: 'TRANSSHIPMENT', label: 'Transshipment' },
  { code: 'ACCIDENT', label: 'Accident' },
  { code: 'OTHERS', label: 'Others' },
] as const;

/** GST rates in percent (the same list serves CGST+SGST halves and IGST). */
export const EWB_GST_RATES = [0, 0.1, 0.25, 1.5, 3, 5, 12, 18, 28] as const;

/** Two-digit GST state code for a state name (the current code, first in the list), or null if unknown. */
export function gstStateCode(stateName: string | null | undefined): string | null {
  const key = (stateName ?? '').trim().toLowerCase();
  if (!key) return null;
  return INDIAN_STATES.find((s) => s.name.toLowerCase() === key)?.gst[0] ?? null;
}
