import type { Address } from '@prisma/client';
import { prisma } from '../../lib/prisma';
import { HttpError } from '../../errors/http-error';
import { loadTrip, type TripFull } from '../tender/tender.service';
import { partyOf } from '../masters/address.mapper';
import { activeForLr } from '../eway/eway.query';
import { toNumber } from '../../utils/number.utils';
import { DOC_CSP } from './html.response';
import {
  DEFAULT_LR_TERMS,
  DELIVERY_TYPE_LABELS,
  FREIGHT_TERMS,
  FREIGHT_TERM_LABELS,
  RISK_LABELS,
  RISK_TYPES,
} from '../../constants/lr.constants';

const esc = (s: unknown) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );

const kg = (n: number | null) => (n == null ? '—' : `${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })} kg`);
const rupees = (n: number | null) =>
  n == null ? '—' : `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2, minimumFractionDigits: 0 })}`;
/** A calendar date stored as midnight UTC, e.g. "04 Dec 2026". */
const day = (d: Date | null) =>
  d ? d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '';
const box = (on: boolean, label: string) =>
  `<span class="ck"><span class="bx">${on ? '&#10003;' : ''}</span>${esc(label)}</span>`;
const cell = (label: string, value: string, extra = '') =>
  `<td${extra}><div class="l">${esc(label)}</div><div class="v">${value}</div></td>`;

/** Consignor / consignee: company, address with state and PIN, GSTIN and phone. */
function party(a: Address | null) {
  if (!a) return '—';
  const p = partyOf(a);
  const place = [p.city, [p.state, p.pincode].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  const last = [p.gstin ? `GSTIN: ${esc(p.gstin)}` : '', p.contactPhone ? `Ph: ${esc(p.contactPhone)}` : '']
    .filter(Boolean)
    .join(' · ');
  return [
    `<strong>${esc(p.name || a.name)}</strong>`,
    `${esc(p.line1)}${place ? `, ${esc(place)}` : ''}`,
    p.contactName ? `Contact: ${esc(p.contactName)}` : '',
    last,
  ]
    .filter(Boolean)
    .join('<br>');
}

/**
 * Invoice value total and a flag for invoice numbers repeated with a different date or value.
 * Each distinct invoice no. counts once (its first stated value); lines with a value but no invoice no. count individually.
 */
function invoiceTotals(
  lines: { invoiceNo: string | null; invoiceDate: string; value: number | null }[],
) {
  const seen = new Map<string, { no: string; date: string; value: number | null; clash: boolean }>();
  let total = 0;
  let any = false;
  for (const l of lines) {
    const no = l.invoiceNo?.trim();
    if (!no) {
      if (l.value != null) {
        total += l.value;
        any = true;
      }
      continue;
    }
    const key = no.toLowerCase();
    const prev = seen.get(key);
    if (!prev) {
      seen.set(key, { no, date: l.invoiceDate, value: l.value, clash: false });
      if (l.value != null) {
        total += l.value;
        any = true;
      }
    } else if (prev.date !== l.invoiceDate || prev.value !== l.value) {
      prev.clash = true;
    }
  }
  return { total: any ? total : null, clashes: [...seen.values()].filter((x) => x.clash).map((x) => x.no) };
}

/** Goods table: one row per material with packages, weight and invoice; old trips show their material text. */
function goods(trip: TripFull, hideMoney = false) {
  const charged = toNumber(trip.chargedWeightKg);
  const declared = toNumber(trip.weightKg);
  const lines = trip.materials.length
    ? trip.materials.map((m) => ({
        qty: m.packageQty,
        packing: m.packageUnit,
        desc:
          m.name +
          (m.dimUnit ? ` (${[m.length, m.width, m.height].map((d) => toNumber(d)).join('×')} ${m.dimUnit})` : ''),
        weight: toNumber(m.weightKg),
        invoiceNo: m.invoiceNo,
        invoiceDate: m.invoiceDate ? m.invoiceDate.toISOString().slice(0, 10) : '',
        invoice: m.invoiceNo ? `${esc(m.invoiceNo)}${m.invoiceDate ? `<br>${esc(day(m.invoiceDate))}` : ''}` : '—',
        value: toNumber(m.invoiceValue),
      }))
    : // Old trips only have the declared total, which is not a weighed figure: it is shown as declared, below.
      [{ qty: null, packing: '', desc: trip.material ?? '—', weight: null, invoiceNo: null, invoiceDate: '', invoice: '—', value: null }];
  const allWeighed = trip.materials.length > 0 && lines.every((l) => l.weight != null);
  const actualSum = allWeighed ? lines.reduce((s, l) => s + l.weight!, 0) : null;
  const rows = lines
    .map(
      (l, i) => `<tr>
<td>${l.qty ?? '—'}</td><td>${esc(l.packing)}</td><td>${esc(l.desc)}</td><td class="r">${kg(l.weight)}</td>
${i === 0 ? `<td class="r" rowspan="${lines.length}">${kg(charged)}</td>` : ''}${hideMoney ? '' : `<td>${l.invoice}</td><td class="r">${l.value != null ? rupees(l.value) : '—'}</td>`}</tr>`,
    )
    .join('');
  const packages = trip.materials.reduce((s, m) => s + m.packageQty, 0);
  const declaredNote = (label: string) => (declared != null ? `<div class="n">${label}: ${kg(declared)}</div>` : '');
  const actualCell =
    actualSum == null
      ? `${declared != null ? `Declared: ${kg(declared)}` : '—'}${trip.materials.length ? '<div class="n">Actual weight not stated on every line</div>' : ''}`
      : declared != null && Math.round(declared * 100) !== Math.round(actualSum * 100)
        ? `${kg(actualSum)}${declaredNote('Declared')}`
        : kg(actualSum);
  const inv = invoiceTotals(lines.map((l) => ({ invoiceNo: l.invoiceNo, invoiceDate: l.invoiceDate, value: l.value })));
  return `<table class="goods"><thead><tr><th>No. of packages</th><th>Packing</th><th>Description (said to contain)</th><th class="r">Actual weight</th><th class="r">Charged weight</th>${hideMoney ? '' : '<th>Invoice no. / date</th><th class="r">Invoice value</th>'}</tr></thead>
<tbody>${rows}</tbody>
<tfoot><tr><td>${packages || '—'}</td><td colspan="2">Total${trip.oversized ? ' · oversized cargo' : ''}</td><td class="r">${actualCell}</td><td class="r">${charged != null ? `${kg(charged)} (FTL)` : '—'}</td>${hideMoney ? '' : `<td></td><td class="r">${inv.total != null ? rupees(inv.total) : '—'}</td>`}</tr></tfoot></table>
${inv.clashes.length && !hideMoney ? `<div class="flag">Note: invoice ${inv.clashes.map(esc).join(', ')} is shown on more than one line with a different date or value. It is counted once in the invoice value total.</div>` : ''}`;
}

const STYLE = `body{font-family:Arial,Helvetica,sans-serif;color:#17202a;margin:0;background:#eef0f4;font-size:13px}
.page{background:#fff;max-width:800px;margin:16px auto;padding:20px 22px;border:2px solid #17202a;box-sizing:border-box}
.top{display:flex;justify-content:space-between;gap:16px}.top h1{font-size:20px;margin:0 0 4px;text-transform:uppercase}.muted{color:#4b5563}
h2{text-align:center;font-size:15px;letter-spacing:.06em;border-top:2px solid #17202a;margin:12px 0 10px;padding-top:10px}
table{width:100%;border-collapse:collapse;margin-bottom:10px}td,th{border:1px solid #6b7280;padding:5px 7px;vertical-align:top;text-align:left}
.l{font-size:11px;color:#4b5563}.v{font-size:13px;font-weight:600;margin-top:2px}.v .n{font-weight:400}
.goods th{font-size:11px;background:#f3f4f6}.goods td{font-size:12px}.goods tfoot td{font-weight:700;font-size:12px}.r{text-align:right}.goods .n,.flag{font-weight:400;font-size:11px}.flag{color:#b42318;margin:-4px 0 10px}
.ck{display:inline-flex;align-items:center;gap:4px;margin-right:12px;font-weight:400}.bx{display:inline-block;width:12px;height:12px;border:1px solid #17202a;font-size:11px;line-height:12px;text-align:center}
.terms{font-size:11px;margin:4px 0 10px;padding-left:18px}.sign td{height:70px;font-size:11px;color:#4b5563;width:33%}
.void{color:#b42318;font-size:26px;font-weight:700;border:3px solid #b42318;display:inline-block;padding:0 10px;transform:rotate(-6deg)}
@media print{body{background:#fff}.page{margin:0 auto;border-width:1.5px}}`;

/** Printable lorry receipt (HTML): a single copy, with a VOID mark when the number was voided. Callers check access first. */
export async function lrHtml(tripId: string, opts: { hideFreight?: boolean } = {}) {
  const trip = await loadTrip(tripId);
  const lr =
    trip.documents.find((d) => d.kind === 'LR' && !d.isVoid) ??
    [...trip.documents].reverse().find((x) => x.kind === 'LR');
  if (!lr) throw new HttpError(404, 'NOT_FOUND', 'No LR has been issued for this shipment yet.');
  const ewbs = activeForLr(trip);
  const [carrier, series] = await Promise.all([
    trip.carrierId ? prisma.company.findUnique({ where: { id: trip.carrierId } }) : null,
    trip.carrierId ? prisma.lrSeries.findUnique({ where: { carrierId: trip.carrierId } }) : null,
  ]);
  const winner = trip.quotes.find((q) => q.isWinner);
  const lrDate = lr.createdAt.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  });
  const name = carrier?.name ?? 'Carrier';
  const contacts = [
    carrier?.phone ? `Ph: ${esc(carrier.phone)}` : '',
    carrier?.gstin ? `GSTIN: ${esc(carrier.gstin)}` : '',
    carrier?.pan ? `PAN: ${esc(carrier.pan)}` : '',
  ]
    .filter(Boolean)
    .join(' · ');
  const freight = toNumber(trip.awardedAmount);
  const basis = `FTL, ${winner?.rateCardLineId ? 'contract rate' : 'quoted rate'}`;
  const distance = trip.lane?.distanceKm;
  const terms = (series?.terms || DEFAULT_LR_TERMS).split('\n').filter(Boolean);
  const ref = trip.reference ? `Ref ${esc(trip.reference)}` : '';

  const page = `<section class="page">
<div class="top"><div><h1>${esc(name)}</h1>${carrier?.address ? `<div class="muted">${esc(carrier.address)}</div>` : ''}${contacts ? `<div class="muted">${contacts}</div>` : ''}</div></div>
<h2>LORRY RECEIPT / CONSIGNMENT NOTE ${lr.isVoid ? '<span class="void">VOID</span>' : ''}</h2>
<table><tr>${cell('LR No.', esc(lr.number))}${cell('LR date', esc(lrDate))}${cell('Booking branch', esc(trip.lrBranch ?? '—'))}${cell('Booking ref. (TMS)', `${esc(trip.number)}${ref ? `<div class="n">${ref}</div>` : ''}`)}${cell('Delivery order no.', esc(trip.deliveryOrderNo ?? '—'))}</tr></table>
<table><tr>${cell('Consignor (sender)', `<span class="n">${party(trip.pickupAddress)}</span>`, ' colspan="2" style="width:50%"')}${cell('Consignee (receiver)', `<span class="n">${party(trip.dropAddress)}</span>`, ' colspan="2"')}</tr>
<tr>${cell('From', esc(trip.pickupAddress?.city ?? trip.lane?.origin ?? '—'))}${cell('To', esc(trip.dropAddress?.city ?? trip.lane?.destination ?? '—'))}${cell('Distance (approx.)', distance ? `${distance.toLocaleString('en-IN')} km` : '—')}${cell('Delivery', esc(DELIVERY_TYPE_LABELS[trip.deliveryType ?? 'DOOR']))}</tr></table>
<table><tr>${cell('Vehicle No.', esc(trip.truckNumber ?? '—'))}${cell('Truck type', esc([trip.truckType, trip.bodyType].filter(Boolean).join(' · ') || '—'))}${cell('Driver', `${esc(trip.driverName ?? '—')}${trip.driverPhone ? `<div class="n">Ph: ${esc(trip.driverPhone)}</div>` : ''}`)}${cell('E-way bill No.', ewbs.length ? ewbs.map((e) => `${esc(e.number)}${e.mock ? '<div class="n" style="color:#b42318">TEST - mock e-way bill, not valid</div>' : ''}${e.validUntil ? `<div class="n">${e.invoiceNumber ? `Inv ${esc(e.invoiceNumber)}, ` : ''}valid till ${esc(day(e.validUntil))}</div>` : ''}`).join('') : 'To follow')}</tr></table>
<div class="v" style="margin:4px 0">Goods</div>
${goods(trip, !!opts.hideFreight)}
<table><tr>${opts.hideFreight ? "" : cell('Freight', `${rupees(freight)} <span class="n">(${basis})</span>${winner?.includes ? `<div class="n" style="font-size:11px">${esc(winner.includes)}</div>` : ''}`, ' style="width:34%"')}
${cell('Freight terms', FREIGHT_TERMS.map((t) => box(trip.freightTerms === t, FREIGHT_TERM_LABELS[t])).join(''))}
${cell('GST payable by', `${box(carrier?.gstOption === 'RCM', 'Consignor / consignee (reverse charge)')}<br>${box(carrier?.gstOption === 'FCM', 'Transporter (forward charge)')}`)}</tr></table>
<table><tr>${cell('Risk', `${RISK_TYPES.map((r) => box(trip.riskType === r, RISK_LABELS[r])).join('')}<div class="l" style="margin-top:6px">Insurance</div><div class="n">${esc(trip.insuranceNote ?? '—')}</div>`, ' style="width:50%"')}
${cell('Remarks', `<span class="n">${esc(trip.lrRemarks ?? '—')}</span>${lr.isVoid ? `<div class="n" style="color:#b42318">Voided: ${esc(lr.voidReason)}</div>` : ''}`)}</tr></table>
<div class="v">Terms of carriage (short)</div>
<ol class="terms">${terms.map((t) => `<li>${esc(t)}</li>`).join('')}</ol>
<table class="sign"><tr><td>Consignor's signature</td><td style="vertical-align:bottom">For ${esc(name)} (authorised signatory)</td><td>Receiver fills at delivery (write the actual counts; sign only for what you received)<br>Received: good ____ damaged ____ missing ____<br>Remarks ______________________<br><br>Name, signature, stamp, date and time</td></tr></table>
</section>`;

  return `<!doctype html><html lang="en"><head>${DOC_CSP}<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>LR ${esc(lr.number)}</title><style>${STYLE}</style></head><body>
${page}
</body></html>`;
}
