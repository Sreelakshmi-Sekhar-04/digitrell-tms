// The e-way bill provider contract (docs/carrier/eway-bill-design.md §3). The mock implements it now; a GSP adapter later.
export type EwbVehicleType = 'R' | 'O';
export interface EwbParty {
  gstin: string; // or 'URP'
  name: string;
  addr1: string;
  place: string;
  pincode: string;
  stateCode: string;
}
export interface EwbItem {
  name: string;
  hsn: string;
  quantity: number;
  uqc: string;
  taxable: number;
  cgstRate: number;
  sgstRate: number;
  igstRate: number;
  cessRate: number;
}
export interface EwbGenerateInput {
  docType: string;
  docNo: string;
  docDate: string; // YYYY-MM-DD
  supplyType: 'O' | 'I';
  subSupplyType: string;
  transactionType: string;
  from: EwbParty;
  to: EwbParty;
  items: EwbItem[];
  totals: { taxable: number; cgst: number; sgst: number; igst: number; cess: number; other: number; invoiceValue: number };
  distanceKm: number;
  transporterId: string;
  transporterName: string;
  vehicleNo: string | null;
  vehicleType: EwbVehicleType;
  transDocNo: string | null;
  transDocDate: string | null;
}
export interface EwbResult {
  number: string;
  generatedAt: Date;
  validUntil: Date | null;
  alert?: string;
}
export interface EwbDetail extends EwbResult {
  status: 'ACTIVE' | 'CANCELLED';
  docType: string;
  docNo: string;
  docDate: string;
  fromGstin: string;
  toGstin: string;
  invoiceValue: number;
  vehicleNo: string | null;
  distanceKm: number;
}
export interface ProviderCtx {
  carrierId: string;
  gstin: string;
  tripId?: string;
  actorId: string;
  mockFail?: string;
}
export interface EwayProvider {
  readonly name: string;
  generate(c: ProviderCtx, i: EwbGenerateInput): Promise<EwbResult>;
  getByNumber(c: ProviderCtx, number: string): Promise<EwbDetail>;
  getByDocument(c: ProviderCtx, docType: string, docNo: string): Promise<EwbDetail | null>;
  updateVehicle(
    c: ProviderCtx,
    i: {
      number: string;
      vehicleNo: string;
      reasonCode: string;
      remark?: string;
      fromPlace: string;
      fromStateCode: string;
      transDocNo?: string;
    },
  ): Promise<{ validUntil: Date | null; updatedAt: Date }>;
  cancel(c: ProviderCtx, i: { number: string; reasonCode: string; remark: string }): Promise<{ cancelledAt: Date }>;
  extend(
    c: ProviderCtx,
    i: {
      number: string;
      vehicleNo: string;
      reasonCode: string;
      remark: string;
      remainingKm: number;
      fromPlace: string;
      fromPincode: string;
      fromStateCode: string;
    },
  ): Promise<{ validUntil: Date }>;
  consolidate(
    c: ProviderCtx,
    i: { vehicleNo: string; fromPlace: string; fromStateCode: string; numbers: string[] },
  ): Promise<{ number: string; generatedAt: Date }>;
  print(c: ProviderCtx, number: string): Promise<{ contentType: 'text/html' | 'application/pdf'; body: string | Buffer }>;
}

export type EwayProviderErrorKind =
  | 'VALIDATION'
  | 'DUPLICATE'
  | 'TOO_LATE'
  | 'NOT_FOUND'
  | 'AUTH'
  | 'TIMEOUT'
  | 'UNAVAILABLE';

export class EwayProviderError extends Error {
  constructor(
    public kind: EwayProviderErrorKind,
    public providerCode: string | null,
    message: string,
    public existingNumber?: string,
  ) {
    super(message);
  }
}
