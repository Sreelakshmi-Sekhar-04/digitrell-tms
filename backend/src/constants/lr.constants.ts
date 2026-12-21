/** Consignment terms printed on the lorry receipt (LR). The frontend keeps a copy in constants/lr.constants.ts. */

export const DELIVERY_TYPES = ['DOOR', 'GODOWN'] as const;
export const FREIGHT_TERMS = ['PAID', 'TO_PAY', 'TO_BE_BILLED'] as const;
export const RISK_TYPES = ['OWNER', 'CARRIER'] as const;

export const DELIVERY_TYPE_LABELS: Record<string, string> = { DOOR: 'Door delivery', GODOWN: 'Godown delivery' };
export const FREIGHT_TERM_LABELS: Record<string, string> = {
  PAID: 'Paid',
  TO_PAY: 'To pay',
  TO_BE_BILLED: 'To be billed',
};
export const RISK_LABELS: Record<string, string> = { OWNER: "Owner's risk", CARRIER: "Carrier's risk" };

/** Printed when the carrier has not written its own terms of carriage (Company profile › LR series). */
export const DEFAULT_LR_TERMS = [
  'Goods are accepted as "said to contain"; the carrier does not check contents.',
  'Damage or shortage must be written on this receipt at delivery and signed by both parties.',
  'Detention beyond the free waiting time at loading or unloading is chargeable as agreed.',
  'This receipt is the contract of carriage between consignor and carrier.',
].join('\n');

/** Longest terms of carriage a carrier may save (characters). */
export const MAX_LR_TERMS = 1200;
