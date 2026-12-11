import { LR_COPY_TEXT } from '../../constants/lr.constants';
import { copiesOf, printIssued, showsFreight, type CopyLabel, type LrPrint } from './lr-render.service';

const esc = (s: unknown) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
const val = (v: unknown) => (v == null || v === '' ? '-' : esc(v));
const rs = (n: number | null | undefined) => (n == null ? '-' : 'Rs. ' + n.toLocaleString('en-IN', { minimumFractionDigits: 2 }));
const day = (d: Date | string | null) =>
  d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) : '-';
const PAY: Record<string, string> = { PAID: 'PAID', TO_PAY: 'TO PAY', TO_BE_BILLED: 'TO BE BILLED' };

const kv = (rows: [string, unknown][]) =>
  `<table class="kv">${rows.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${val(v)}</td></tr>`).join('')}</table>`;
const section = (title: string, body: string) => `<section><h2>${esc(title)}</h2>${body}</section>`;

function page(p: LrPrint, label: string) {
  const c = p.content;
  const fr = c.freight;
  const rc = p.receiver;
  const goods = `<table class="goods"><tr><th>#</th><th>Packages</th><th>Type</th><th>Packing</th><th>Description</th><th>Actual wt</th><th>Charged wt</th><th>Invoice</th><th>Value</th></tr>${c.items
    .map(
      (i, n) =>
        `<tr><td>${n + 1}</td><td>${i.packages}</td><td>${esc(i.packageType)}</td><td>${val(i.packingType)}</td><td>${val(i.description)}</td><td>${i.actualWeight} ${esc(i.weightUnit)}</td><td>${i.chargedWeight ?? '-'}</td><td>${val(i.invoiceNo)}</td><td>${rs(i.invoiceValue)}</td></tr>`,
    )
    .join('')}<tr class="tot"><td></td><td>${c.totals.packages}</td><td colspan="3">Total</td><td>${c.totals.actualWeight}</td><td>${c.totals.chargedWeight}</td><td colspan="2"></td></tr></table>`;
  return `<div class="page">
${p.watermark ? `<div class="wm">${p.watermark}</div>` : ''}
<header><div><h1>${val(c.header.carrier.name)}</h1><div class="m">${val(c.header.carrier.address)}<br>GSTIN ${val(c.header.carrier.gstin)} &middot; PAN ${val(c.header.carrier.pan)}</div></div>
<div class="r"><div class="m">LORRY RECEIPT</div><div class="no">${p.number ? esc(p.number) : 'DRAFT'}</div><div class="m">Date ${esc(day(p.issuedAt ?? new Date()))}</div><b>${esc(LR_COPY_TEXT[label as CopyLabel] ?? label)}</b></div></header>
<p class="refs">Booking branch ${val(c.header.bookingBranch)} &middot; Delivery branch ${val(c.header.deliveryBranch)} &middot; Shipment ${val(c.header.shipmentNo)} &middot; Booking ref ${val(c.header.bookingRef)} &middot; Trip ref ${val(c.header.deliveryOrderNo)}</p>
<div class="two">${section('Consignor', kv([['Name', c.consignor.name], ['GSTIN', c.consignor.gstin], ['PAN', c.consignor.pan], ['Address', c.consignor.address], ['Pickup at', c.consignor.pickupAddress], ['Contact', c.consignor.contact]]))}
${section('Consignee', kv([['Name', c.consignee.name], ['Legal name', c.consignee.legalName], ['GSTIN', c.consignee.gstin], ['PAN', c.consignee.pan], ['Registered', c.consignee.registeredAddress], ['Delivery at', c.consignee.deliveryAddress], ['Contact', c.consignee.contact]]))}</div>
<div class="two">${section('Route', kv([['From', c.route.from], ['To', c.route.to], ['Distance', c.route.distanceKm != null ? `${c.route.distanceKm} km` : null]]))}
${section('Truck, driver and e-way bill', kv([['Vehicle', `${c.vehicle.number} ${c.vehicle.truckType} ${c.vehicle.bodyType}`], ['Driver', `${c.driver.name} ${c.driver.phone}`], ['Licence', c.driver.licenceNumber], ['E-way bill', `${c.eway.number ?? '-'}${c.eway.validUntil ? ` valid until ${c.eway.validUntil}` : ''}`]]))}</div>
${section('Goods', goods)}
${section(
  'Freight and payment',
  showsFreight(label)
    ? kv([['Freight', rs(fr.amount ?? fr.agreed)], ['Payment', PAY[fr.type] ?? fr.type], ['Status', fr.paymentStatus], ['GST payable by', fr.gstPayer], ['GST rate', fr.gstRatePct != null ? `${fr.gstRatePct}%` : null], ['GST amount', rs(fr.gstAmount)]])
    : '<p>As per the consignor and carrier agreement.</p>',
)}
${section('Terms', kv([['Risk', c.terms.riskType], ['Insurer', c.terms.insurer], ['Policy', c.terms.policyNo], ['Insured value', rs(c.terms.insuredValue)], ['Special handling', c.terms.specialHandling], ['Remarks', c.terms.remarks]]) + (c.terms.conditions ? `<p class="cond">${esc(c.terms.conditions)}</p>` : ''))}
<div class="sig"><div>Consignor<br>${val(c.signatures.consignorAckName)}</div><div>Carrier stamp and representative<br>${val(c.signatures.carrierRepName ?? p.issuedBy)}</div><div>Receiver<br>${val(rc?.name)}${rc ? `<br>${rc.qty ?? '-'} received, ${rc.damaged ?? 0} damaged, ${rc.short ?? 0} short` : ''}</div></div>
${p.watermark === 'VOID' ? `<p class="void">Voided: ${val(p.voidReason)}</p>` : ''}
</div>`;
}

/** Printable HTML built from a print model (the frozen snapshot of an issued LR, or a draft). */
export function lrHtmlOf(p: LrPrint, copy: CopyLabel | null) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>LR ${esc(p.number ?? 'draft')}</title>
<style>body{font-family:Arial,Helvetica,sans-serif;color:#17202a;margin:0;background:#f4f6f8}.page{position:relative;background:#fff;max-width:780px;margin:12px auto;padding:20px 24px;page-break-after:always;overflow:hidden}
header{display:flex;justify-content:space-between;border:1px solid #8a94a0;padding:8px 10px}h1{font-size:18px;margin:0 0 4px}.m{font-size:11px;color:#5b6572}.r{text-align:right}.no{font-size:20px;font-weight:700}
.refs{font-size:11px;border:1px solid #8a94a0;padding:4px 8px;margin:6px 0}.two{display:grid;grid-template-columns:1fr 1fr;gap:8px}section{border:1px solid #8a94a0;margin-bottom:8px}h2{font-size:10px;text-transform:uppercase;background:#eef1f4;margin:0;padding:3px 8px}
table{border-collapse:collapse;width:100%;font-size:12px}.kv th{width:90px;text-align:left;color:#5b6572;font-size:11px;font-weight:400;padding:2px 8px;vertical-align:top}.kv td{padding:2px 4px}.goods th,.goods td{border-bottom:1px solid #d5dae0;padding:3px 6px;text-align:left}.goods th{font-size:10px;color:#5b6572}.tot td{font-weight:700}
.cond{font-size:10px;margin:4px 8px;white-space:pre-wrap}.sig{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:10px}.sig div{border:1px solid #8a94a0;min-height:80px;padding:6px;font-size:11px}.void{color:#b42318}
.wm{position:absolute;top:35%;left:0;right:0;text-align:center;font-size:120px;font-weight:700;color:rgba(154,164,176,.25);transform:rotate(-30deg);pointer-events:none}
@media print{body{background:#fff}.page{margin:0;max-width:none}}</style></head><body>${copiesOf(p, copy).map((l) => page(p, l)).join('')}</body></html>`;
}

/** Printable lorry receipt (HTML) of the issued LR, rebuilt from its frozen snapshot. Callers check access first. */
export async function lrHtml(tripId: string, copy: CopyLabel | null = null) {
  return lrHtmlOf(await printIssued(tripId), copy);
}
