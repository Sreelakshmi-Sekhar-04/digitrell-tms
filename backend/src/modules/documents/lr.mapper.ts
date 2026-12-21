import { toNumber } from '../../utils/number.utils';

type TermsRow = {
  deliveryType: string | null;
  freightTerms: string | null;
  riskType: string | null;
  insuranceNote: string | null;
};

/** The consignment terms chosen at booking (printed on the LR); null on trips booked before they existed. */
export const consignmentOf = (t: TermsRow) =>
  t.deliveryType || t.freightTerms || t.riskType
    ? {
        deliveryType: t.deliveryType,
        freightTerms: t.freightTerms,
        riskType: t.riskType,
        insuranceNote: t.insuranceNote,
      }
    : null;

type LrRow = {
  chargedWeightKg: { toString(): string } | null;
  lrBranch: string | null;
  lrRemarks: string | null;
  documents: { kind: string; isVoid: boolean; validUntil: Date | null }[];
};

/** What the carrier entered when issuing the LR, to prefill a reissue. */
export const lrEntryOf = (t: LrRow) => {
  const eway = t.documents.find((d) => d.kind === 'EWAY_BILL' && !d.isVoid);
  return {
    ewayValidUntil: eway?.validUntil ? eway.validUntil.toISOString().slice(0, 10) : null,
    chargedWeightKg: toNumber(t.chargedWeightKg),
    branch: t.lrBranch,
    remarks: t.lrRemarks,
  };
};
