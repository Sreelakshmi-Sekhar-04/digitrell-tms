import type { Consignment } from '@/types/trip.types';
import { deliveryTypeLabel, freightTermsLabel, riskLabel } from '@/constants/lr.constants';

/** "Door delivery · To be billed · Owner's risk · Insured: policy 1234": the LR terms in one line. */
export const consignmentLine = (c: Consignment) =>
  [
    deliveryTypeLabel(c.deliveryType),
    freightTermsLabel(c.freightTerms),
    riskLabel(c.riskType),
    c.insuranceNote ? `Insurance: ${c.insuranceNote}` : '',
  ]
    .filter(Boolean)
    .join(' · ');
