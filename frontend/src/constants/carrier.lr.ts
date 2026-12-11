import type { Tone } from '@/components/ui/Chip';

/** Option lists and labels of the structured LR form (mirror backend constants/lr.constants.ts). */
export const LR_STATE_UI: Record<string, { label: string; tone: Tone }> = {
  DRAFT: { label: 'Draft', tone: 'neutral' },
  GENERATED: { label: 'LR generated', tone: 'progress' },
  ISSUED: { label: 'LR issued', tone: 'progress' },
  POD_SUBMITTED: { label: 'POD submitted', tone: 'action' },
  POD_VERIFIED: { label: 'POD verified', tone: 'success' },
};

export const PACKAGE_TYPE_OPTIONS = [
  { value: 'PALLETS', label: 'Pallets' },
  { value: 'CARTONS', label: 'Cartons' },
  { value: 'BAGS', label: 'Bags' },
  { value: 'DRUMS', label: 'Drums' },
  { value: 'BOXES', label: 'Boxes' },
  { value: 'BUNDLES', label: 'Bundles' },
  { value: 'OTHER', label: 'Other' },
];
export const FREIGHT_TYPE_OPTIONS = [
  { value: 'PAID', label: 'Paid' },
  { value: 'TO_PAY', label: 'To pay' },
  { value: 'TO_BE_BILLED', label: 'To be billed' },
];
export const PAYMENT_STATUS_OPTIONS = [
  { value: 'UNPAID', label: 'Unpaid' },
  { value: 'PART_PAID', label: 'Part paid' },
  { value: 'PAID', label: 'Paid' },
];
export const GST_PAYER_OPTIONS = [
  { value: 'CONSIGNOR', label: 'Consignor' },
  { value: 'CONSIGNEE', label: 'Consignee' },
  { value: 'TRANSPORTER', label: 'Transporter' },
  { value: 'RCM', label: 'Reverse charge (RCM)' },
];
export const RISK_OPTIONS = [
  { value: 'OWNER_RISK', label: "Owner's risk" },
  { value: 'CARRIER_RISK', label: "Carrier's risk" },
];
export const COPY_OPTIONS = [
  { value: 'CONSIGNOR', label: 'Consignor copy' },
  { value: 'CONSIGNEE', label: 'Consignee copy' },
  { value: 'CARRIER', label: 'Carrier copy' },
  { value: 'DRIVER', label: 'Driver copy' },
  { value: 'OFFICE', label: 'Office copy' },
];
export const EMPTY_LR_ITEM = {
  packages: '1',
  packageType: 'CARTONS',
  packingType: '',
  description: '',
  actualWeight: '',
  chargedWeight: '',
  weightUnit: 'KG',
  invoiceNo: '',
  invoiceValue: '',
};
