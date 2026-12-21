/** Consignment terms printed on the lorry receipt. Mirrors backend/src/constants/lr.constants.ts; keep both in step. */

export const DELIVERY_TYPE_OPTIONS = [
  { value: 'DOOR', label: 'Door delivery' },
  { value: 'GODOWN', label: 'Godown delivery' },
];
export const FREIGHT_TERM_OPTIONS = [
  { value: 'TO_BE_BILLED', label: 'To be billed' },
  { value: 'PAID', label: 'Paid' },
  { value: 'TO_PAY', label: 'To pay' },
];
export const RISK_OPTIONS = [
  { value: 'OWNER', label: "Owner's risk" },
  { value: 'CARRIER', label: "Carrier's risk" },
];

const labelOf = (list: { value: string; label: string }[], v: string | null | undefined) =>
  list.find((o) => o.value === v)?.label ?? '';
export const deliveryTypeLabel = (v?: string | null) => labelOf(DELIVERY_TYPE_OPTIONS, v);
export const freightTermsLabel = (v?: string | null) => labelOf(FREIGHT_TERM_OPTIONS, v);
export const riskLabel = (v?: string | null) => labelOf(RISK_OPTIONS, v);
