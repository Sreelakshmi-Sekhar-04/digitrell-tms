import PDFDocument from 'pdfkit';
import { LR_COPY_TEXT } from '../../constants/lr.constants';
import type { LrContent } from './lr-content.service';
import { copiesOf, showsFreight, type CopyLabel, type LrPrint } from './lr-render.service';

/**
 * LR as a PDF (pdfkit, standard Helvetica). One A4 page per copy label, in 8 blocks:
 * header, consignor and consignee, route, truck / driver / e-way bill, goods, freight and payment,
 * terms, signatures. The rupee sign is not in the standard fonts, so amounts print as "Rs.".
 */

const M = 28;
const W = 595.28 - 2 * M;
const INK = '#17202a';
const MUTED = '#5b6572';
const LINE = '#8a94a0';

const rs = (n: number | null | undefined) =>
  n == null ? '-' : 'Rs. ' + n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qty = (n: number | null | undefined) => (n == null ? '-' : n.toLocaleString('en-IN', { maximumFractionDigits: 2 }));
const dt = (d: Date | string | null | undefined) =>
  d
    ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })
    : '-';
const dtm = (d: Date | string | null | undefined) =>
  d
    ? new Date(d).toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
        timeZone: 'Asia/Kolkata',
      })
    : '-';
const text = (v: unknown) => (v == null || v === '' ? '-' : String(v));
const PAY: Record<string, string> = { PAID: 'PAID', TO_PAY: 'TO PAY', TO_BE_BILLED: 'TO BE BILLED' };
const GST: Record<string, string> = {
  CONSIGNOR: 'Consignor',
  CONSIGNEE: 'Consignee',
  TRANSPORTER: 'Transporter',
  RCM: 'Reverse charge (RCM)',
};
const RISK: Record<string, string> = { OWNER_RISK: "At owner's risk", CARRIER_RISK: "At carrier's risk" };

type Doc = InstanceType<typeof PDFDocument>;

/** Heading strip + body text inside a bordered box; returns the box height used. */
function block(doc: Doc, y: number, title: string, x = M, w = W, h?: number) {
  doc.rect(x, y, w, 13).fill('#eef1f4');
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(7.5).text(title.toUpperCase(), x + 5, y + 3.5, { width: w - 10 });
  return { x: x + 5, y: y + 17, w: w - 10, top: y, bw: w, h };
}
const box = (doc: Doc, x: number, y: number, w: number, h: number) =>
  doc.lineWidth(0.6).strokeColor(LINE).rect(x, y, w, h).stroke();

/** "Label  value" lines. */
function pairs(doc: Doc, x: number, y: number, w: number, rows: [string, unknown][], size = 8.5) {
  let cy = y;
  for (const [k, v] of rows) {
    doc.font('Helvetica').fontSize(7).fillColor(MUTED).text(k, x, cy, { width: 70 });
    doc.font('Helvetica').fontSize(size).fillColor(INK);
    const val = v === '' ? '' : text(v);
    const h = doc.heightOfString(val, { width: w - 74 });
    doc.text(val, x + 72, cy - 0.5, { width: w - 74 });
    cy += Math.max(h, 10) + 2.5;
  }
  return cy;
}

function drawPage(doc: Doc, p: LrPrint, label: string, allFreight: boolean) {
  const c = p.content;
  const freightOk = allFreight || showsFreight(label);
  let y = M;

  // 1. Header
  const h1 = 64;
  box(doc, M, y, W, h1);
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(14).text(text(c.header.carrier.name), M + 6, y + 6, { width: W * 0.58 });
  doc.font('Helvetica').fontSize(8).fillColor(MUTED).text(text(c.header.carrier.address), M + 6, y + 23, { width: W * 0.58, height: 22 });
  doc.text(`GSTIN ${text(c.header.carrier.gstin)}   PAN ${text(c.header.carrier.pan)}`, M + 6, y + 50, { width: W * 0.58 });
  const rx = M + W * 0.6;
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(9).text('LORRY RECEIPT', rx, y + 6, { width: W * 0.4 - 6, align: 'right' });
  doc.fontSize(13).text(p.number ?? 'DRAFT - number not issued', rx, y + 18, { width: W * 0.4 - 6, align: 'right' });
  doc.font('Helvetica').fontSize(8).fillColor(MUTED).text(`Date ${dt(p.issuedAt ?? new Date())}`, rx, y + 35, { width: W * 0.4 - 6, align: 'right' });
  doc.font('Helvetica-Bold').fillColor(INK).text(LR_COPY_TEXT[label as CopyLabel] ?? label, rx, y + 48, { width: W * 0.4 - 6, align: 'right' });
  y += h1;
  const refs = `Booking branch: ${text(c.header.bookingBranch)}   Delivery branch: ${text(c.header.deliveryBranch)}   Shipment: ${text(c.header.shipmentNo)}   Booking ref: ${text(c.header.bookingRef)}   Trip ref: ${text(c.header.deliveryOrderNo)}`;
  box(doc, M, y, W, 16);
  doc.font('Helvetica').fontSize(7.5).fillColor(INK).text(refs, M + 6, y + 4.5, { width: W - 12, lineBreak: false });
  y += 22;

  // 2. Consignor and consignee
  const half = (W - 6) / 2;
  const partyRows = (pt: LrContent['consignor'] | LrContent['consignee'], delivery: boolean): [string, unknown][] => {
    const consignee = pt as LrContent['consignee'];
    const consignor = pt as LrContent['consignor'];
    return delivery
      ? [
          ['Name', consignee.name],
          ['Legal name', consignee.legalName],
          ['GSTIN', consignee.gstin],
          ['PAN', consignee.pan],
          ['Registered', consignee.registeredAddress],
          ['Delivery at', consignee.deliveryAddress],
          ['Contact', consignee.contact],
        ]
      : [
          ['Name', consignor.name],
          ['GSTIN', consignor.gstin],
          ['PAN', consignor.pan],
          ['Address', consignor.address],
          ['Pickup at', consignor.pickupAddress],
          ['Contact', consignor.contact],
        ];
  };
  const a = block(doc, y, 'Consignor', M, half);
  const ay = pairs(doc, a.x, a.y, a.w, partyRows(c.consignor, false));
  const b = block(doc, y, 'Consignee', M + half + 6, half);
  const by = pairs(doc, b.x, b.y, b.w, partyRows(c.consignee, true));
  const h2 = Math.max(ay, by) - y + 4;
  box(doc, M, y, half, h2);
  box(doc, M + half + 6, y, half, h2);
  y += h2 + 6;

  // 3. Route + 4. Truck, driver, e-way bill
  const r = block(doc, y, 'Route', M, half);
  const ry = pairs(doc, r.x, r.y, r.w, [
    ['From', c.route.from],
    ['To', c.route.to],
    ['Distance', c.route.distanceKm != null ? `${c.route.distanceKm} km` : '-'],
  ]);
  const t = block(doc, y, 'Truck, driver and e-way bill', M + half + 6, half);
  const ty = pairs(doc, t.x, t.y, t.w, [
    ['Vehicle', `${text(c.vehicle.number)}  ${[c.vehicle.truckType, c.vehicle.bodyType].filter(Boolean).join(' / ')}`],
    ['Driver', `${text(c.driver.name)}  ${c.driver.phone ?? ''}`],
    ['Licence', c.driver.licenceNumber],
    ['E-way bill', `${text(c.eway.number)}${c.eway.validUntil ? `  valid until ${c.eway.validUntil}` : ''}`],
  ]);
  const h3 = Math.max(ry, ty) - y + 4;
  box(doc, M, y, half, h3);
  box(doc, M + half + 6, y, half, h3);
  y += h3 + 6;

  // 5. Goods
  const g = block(doc, y, 'Goods', M, W);
  y = g.y - 2;
  const cols = [
    ['#', 16],
    ['Pkgs', 34],
    ['Type', 52],
    ['Packing', 56],
    ['Description', 150],
    ['Actual wt', 54],
    ['Charged wt', 56],
    ['Invoice no', 62],
    ['Value (Rs.)', 59],
  ] as const;
  const head = (yy: number) => {
    let x = M;
    doc.font('Helvetica-Bold').fontSize(7).fillColor(MUTED);
    for (const [n, w] of cols) {
      doc.text(n, x + 2, yy + 1, { width: w - 4, lineBreak: false });
      x += w;
    }
    return yy + 11;
  };
  y = head(y);
  doc.font('Helvetica').fontSize(8).fillColor(INK);
  c.items.forEach((i, n) => {
    const cells = [
      String(n + 1),
      qty(i.packages),
      i.packageType,
      text(i.packingType),
      text(i.description),
      `${qty(i.actualWeight)} ${i.weightUnit}`,
      i.chargedWeight != null ? `${qty(i.chargedWeight)} ${i.weightUnit}` : '-',
      text(i.invoiceNo),
      i.invoiceValue != null ? qty(i.invoiceValue) : '-',
    ];
    const rowH = Math.max(11, doc.heightOfString(cells[4], { width: cols[4][1] - 4 }) + 3);
    let x = M;
    cells.forEach((v, k) => {
      doc.text(v, x + 2, y, { width: cols[k][1] - 4, height: rowH, lineBreak: k === 4 });
      x += cols[k][1];
    });
    y += rowH;
    doc.moveTo(M, y - 1).lineTo(M + W, y - 1).lineWidth(0.3).strokeColor('#c8ced6').stroke();
  });
  doc.font('Helvetica-Bold').fontSize(8).fillColor(INK);
  doc.text(`Total: ${qty(c.totals.packages)} packages    Actual ${qty(c.totals.actualWeight)}    Charged ${qty(c.totals.chargedWeight)}`, M + 6, y + 2, { width: W - 12 });
  y += 14;
  box(doc, M, g.top, W, y - g.top);
  y += 6;

  // 6. Freight and payment
  const f = block(doc, y, 'Freight and payment', M, W);
  let fy: number;
  if (freightOk) {
    const fr = c.freight;
    const left = pairs(doc, f.x, f.y, f.w / 2 - 4, [
      ['Freight', rs(fr.amount ?? fr.agreed)],
      ['Payment', PAY[fr.type] ?? fr.type],
      ['Status', fr.paymentStatus],
    ]);
    const right = pairs(doc, f.x + f.w / 2, f.y, f.w / 2, [
      ['GST payable by', fr.gstPayer ? GST[fr.gstPayer] : '-'],
      ['GST rate', fr.gstRatePct != null ? `${fr.gstRatePct}%` : '-'],
      ['GST amount', rs(fr.gstAmount)],
    ]);
    fy = Math.max(left, right);
  } else {
    fy = pairs(doc, f.x, f.y, f.w, [['Freight', 'As per the consignor and carrier agreement']]);
  }
  box(doc, M, f.top, W, fy - f.top + 3);
  y = fy + 9;

  // 7. Terms
  const tm = c.terms;
  const tb = block(doc, y, 'Terms', M, W);
  let ty2 = pairs(doc, tb.x, tb.y, tb.w, [
    ['Risk', tm.riskType ? RISK[tm.riskType] : '-'],
    ['Insurance', `${text(tm.insurer)}  Policy ${text(tm.policyNo)}  Insured value ${rs(tm.insuredValue)}`],
    ['Special handling', tm.specialHandling],
    ['Remarks', tm.remarks],
  ]);
  if (tm.conditions) {
    doc.font('Helvetica-Bold').fontSize(7).fillColor(MUTED).text('Conditions of carriage', tb.x, ty2, { width: tb.w });
    doc.font('Helvetica').fontSize(6.5).fillColor(INK);
    const room = 842 - M - 120 - ty2 - 10;
    const h = Math.min(doc.heightOfString(tm.conditions, { width: tb.w }), Math.max(room, 30));
    doc.text(tm.conditions, tb.x, ty2 + 9, { width: tb.w, height: h });
    ty2 += 9 + h + 3;
  }
  box(doc, M, tb.top, W, ty2 - tb.top + 3);
  y = ty2 + 9;

  // 8. Signatures
  const sg = c.signatures;
  const rc = p.receiver;
  const sh = 96;
  const sw = (W - 12) / 3;
  const cell = (i: number, title: string, rows: [string, unknown][]) => {
    const x = M + i * (sw + 6);
    const s = block(doc, y, title, x, sw);
    pairs(doc, s.x, s.y, s.w, rows, 8);
    box(doc, x, y, sw, sh);
  };
  cell(0, 'Consignor', [
    ['Name', sg.consignorAckName],
    ['Date / time', sg.consignorAckAt ? dtm(sg.consignorAckAt) : '-'],
    ['Signature', ''],
  ]);
  cell(1, 'Carrier stamp and representative', [
    ['Name', sg.carrierRepName ?? p.issuedBy],
    ['Issued', dtm(p.issuedAt)],
    ['Signature', ''],
  ]);
  cell(2, 'Receiver (consignee)', [
    ['Name', rc?.name],
    ['Date', rc?.receivedAt ? dtm(rc.receivedAt) : ''],
    ['Qty received', rc?.qty != null ? qty(rc.qty) : ''],
    ['Damage / short', rc ? `${rc.damaged ?? 0} damaged / ${rc.short ?? 0} short${rc.remarks ? ` - ${rc.remarks}` : ''}` : ''],
    ['Signature', ''],
  ]);

  // Watermark
  if (p.watermark) {
    doc.save();
    doc.fillColor(p.watermark === 'VOID' ? '#b42318' : '#9aa4b0').opacity(0.18);
    doc.rotate(-35, { origin: [297, 420] }).font('Helvetica-Bold').fontSize(110);
    doc.text(p.watermark, 60, 360, { width: 480, align: 'center', lineBreak: false });
    doc.restore();
    doc.opacity(1);
  }
  if (p.watermark === 'VOID' && p.voidReason)
    doc.font('Helvetica').fontSize(8).fillColor('#b42318').text(`Voided: ${p.voidReason}`, M, 842 - M - 12, { width: W, lineBreak: false });
}

/** The LR as a PDF buffer: one page per copy (or just `copy`). */
/** `allFreight`: print the freight on every copy (the shipper's own download); otherwise driver and consignee copies leave it out. */
export function lrPdf(p: LrPrint, copy: CopyLabel | null, allFreight = false): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: M,
      autoFirstPage: false,
      info: { Title: `LR ${p.number ?? 'draft'}`, Producer: 'DigitRell TMS' },
    });
    const chunks: Buffer[] = [];
    doc.on('data', (b: Buffer) => chunks.push(b));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    for (const label of copiesOf(p, copy)) {
      doc.addPage({ size: 'A4', margin: M });
      drawPage(doc, p, label, allFreight);
    }
    doc.end();
  });
}
