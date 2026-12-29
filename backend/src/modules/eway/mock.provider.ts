import { env } from '../../config/env';
import { validityEnd } from './eway.rules';
import {
  EwayProviderError,
  type EwayProvider,
  type EwbDetail,
  type EwbGenerateInput,
  type EwbResult,
  type ProviderCtx,
} from './eway.provider';
import { ewbHtml } from './eway.html';

interface MockRecord {
  number: string;
  status: 'ACTIVE' | 'CANCELLED';
  generatedAt: Date;
  validUntil: Date | null;
  input: EwbGenerateInput;
  vehicleNo: string | null;
}

/**
 * In-memory stand-in for the government system. Lost on restart (fine for development and Playwright).
 * Failures are forced only when env.ewayMockFailures is on, by an invoice-number suffix (-FAIL-GSTIN, -FAIL-DUP,
 * -FAIL-DIST, -FAIL-VEH, -FAIL-TIMEOUT, -FAIL-TIMEOUT-SAVED, -FAIL-500) or by the x-ewb-mock-fail header (ctx.mockFail).
 */
export class MockProvider implements EwayProvider {
  readonly name = 'mock';
  private records = new Map<string, MockRecord>();
  private counter = 0;

  private nextNumber() {
    this.counter += 1;
    return `3${String(Date.now()).slice(-6)}${String(this.counter).padStart(5, '0')}`;
  }

  private failure(c: ProviderCtx, docNo?: string): string | null {
    if (!env.ewayMockFailures) return null;
    if (c.mockFail) return c.mockFail.toUpperCase().replace(/^-?FAIL-/, '');
    const m = /-FAIL-([A-Z0-9-]+)$/i.exec(docNo ?? '');
    return m ? m[1].toUpperCase() : null;
  }

  private find(number: string) {
    const r = this.records.get(number);
    if (!r) throw new EwayProviderError('NOT_FOUND', 'MOCK-404', `E-way bill ${number} was not found.`);
    return r;
  }

  private detailOf(r: MockRecord): EwbDetail {
    return {
      number: r.number,
      generatedAt: r.generatedAt,
      validUntil: r.validUntil,
      status: r.status,
      docType: r.input.docType,
      docNo: r.input.docNo,
      docDate: r.input.docDate,
      fromGstin: r.input.from.gstin,
      toGstin: r.input.to.gstin,
      invoiceValue: r.input.totals.invoiceValue,
      vehicleNo: r.vehicleNo,
      distanceKm: r.input.distanceKm,
    };
  }

  private create(i: EwbGenerateInput): MockRecord {
    const now = new Date();
    const r: MockRecord = {
      number: this.nextNumber(),
      status: 'ACTIVE',
      generatedAt: now,
      validUntil: i.vehicleNo ? validityEnd(now, i.distanceKm, i.vehicleType === 'O') : null,
      input: i,
      vehicleNo: i.vehicleNo,
    };
    this.records.set(r.number, r);
    return r;
  }

  async generate(c: ProviderCtx, i: EwbGenerateInput): Promise<EwbResult> {
    const f = this.failure(c, i.docNo);
    if (f === 'GSTIN') throw new EwayProviderError('VALIDATION', '301', 'Invalid GSTIN of the recipient.');
    if (f === 'DIST') throw new EwayProviderError('VALIDATION', '338', 'Distance between the pincodes is not correct.');
    if (f === 'VEH' && i.vehicleNo) throw new EwayProviderError('VALIDATION', '312', 'Vehicle number is not valid.');
    if (f === '500') throw new EwayProviderError('UNAVAILABLE', 'HTTP-500', 'The e-way bill system is not available.');
    if (f === 'TIMEOUT') throw new EwayProviderError('TIMEOUT', null, 'The e-way bill system did not answer in time.');
    if (f === 'TIMEOUT-SAVED') {
      this.create(i);
      throw new EwayProviderError('TIMEOUT', null, 'The e-way bill system did not answer in time.');
    }
    const dup = [...this.records.values()].find(
      (r) => r.status === 'ACTIVE' && r.input.docType === i.docType && r.input.docNo === i.docNo,
    );
    if (f === 'DUP' || dup) {
      const existing = dup ?? this.create(i);
      throw new EwayProviderError('DUPLICATE', '604', 'An e-way bill is already generated for this document.', existing.number);
    }
    const r = this.create(i);
    return { number: r.number, generatedAt: r.generatedAt, validUntil: r.validUntil };
  }

  async getByNumber(_c: ProviderCtx, number: string): Promise<EwbDetail> {
    const known = this.records.get(number);
    if (known) return this.detailOf(known);
    if (!/^\d{12}$/.test(number)) throw new EwayProviderError('NOT_FOUND', 'MOCK-404', `E-way bill ${number} was not found.`);
    // Demo: an unknown 12-digit number returns a synthetic bill, so Fetch can be shown without a portal.
    const generatedAt = new Date(Date.now() - 2 * 3600 * 1000);
    return {
      number,
      generatedAt,
      validUntil: validityEnd(generatedAt, 300, false),
      status: 'ACTIVE',
      docType: 'INV',
      docNo: `MOCK-${number.slice(-4)}`,
      docDate: generatedAt.toISOString().slice(0, 10),
      fromGstin: '27AAAAA0000A1Z5',
      toGstin: '29BBBBB0000B1Z5',
      invoiceValue: 120000,
      vehicleNo: null,
      distanceKm: 300,
    };
  }

  async getByDocument(_c: ProviderCtx, docType: string, docNo: string): Promise<EwbDetail | null> {
    const r = [...this.records.values()].find((x) => x.status === 'ACTIVE' && x.input.docType === docType && x.input.docNo === docNo);
    return r ? this.detailOf(r) : null;
  }

  async updateVehicle(c: ProviderCtx, i: Parameters<EwayProvider['updateVehicle']>[1]) {
    if (this.failure(c) === 'VEH') throw new EwayProviderError('VALIDATION', '312', 'Vehicle number is not valid.');
    const r = this.find(i.number);
    if (r.status !== 'ACTIVE') throw new EwayProviderError('VALIDATION', '324', 'This e-way bill is cancelled.');
    const now = new Date();
    r.vehicleNo = i.vehicleNo;
    if (!r.validUntil) r.validUntil = validityEnd(now, r.input.distanceKm, r.input.vehicleType === 'O');
    return { validUntil: r.validUntil, updatedAt: now };
  }

  async cancel(_c: ProviderCtx, i: { number: string; reasonCode: string; remark: string }) {
    const r = this.find(i.number);
    if (Date.now() - r.generatedAt.getTime() > 24 * 3600 * 1000)
      throw new EwayProviderError('TOO_LATE', '312', 'An e-way bill can be cancelled only within 24 hours of generation.');
    r.status = 'CANCELLED';
    return { cancelledAt: new Date() };
  }

  async extend(_c: ProviderCtx, i: Parameters<EwayProvider['extend']>[1]) {
    const r = this.find(i.number);
    const validUntil = validityEnd(new Date(), i.remainingKm, r.input.vehicleType === 'O');
    r.validUntil = validUntil;
    return { validUntil };
  }

  async consolidate(_c: ProviderCtx, i: Parameters<EwayProvider['consolidate']>[1]) {
    return { number: this.nextNumber(), generatedAt: new Date() };
  }

  async print(_c: ProviderCtx, number: string) {
    const r = this.find(number);
    return { contentType: 'text/html' as const, body: ewbHtml(this.toPrint(r)) };
  }

  private toPrint(r: MockRecord) {
    const i = r.input;
    return {
      number: r.number,
      status: r.status,
      generatedAt: r.generatedAt,
      validUntil: r.validUntil,
      docType: i.docType,
      docNo: i.docNo,
      docDate: i.docDate,
      from: i.from,
      to: i.to,
      items: i.items,
      invoiceValue: i.totals.invoiceValue,
      vehicleNo: r.vehicleNo,
      distanceKm: i.distanceKm,
      transporterName: i.transporterName,
      provider: 'mock',
    };
  }
}
