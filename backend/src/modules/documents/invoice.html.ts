import { prisma } from '../../lib/prisma';
import { HttpError } from '../../errors/http-error';
import { loadTrip } from '../tender/tender.service';
import { currentInvoice } from '../billing/billing.service';
import { toNumber } from '../../utils/number.utils';
import { DOC_CSP } from './html.response';

const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const rupees = (n: number | null) => (n == null ? '—' : `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2, minimumFractionDigits: 0 })}`);
const day = (d: Date | null) => (d ? d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) : '—');

const STATUS: Record<string, string> = { RECEIVED: 'Received, waiting for approval', APPROVED: 'Approved', PAID: 'Paid', QUERIED: 'Queried: waiting for the carrier' };

/**
 * The carrier's current invoice for a shipment as a printable page. Callers check first that the shipment is the
 * requesting shipper's or the requesting carrier's own. Only the figures both sides already see on the invoice
 * (freight, detention, claim deduction, total, status) appear; nothing internal.
 */
export async function invoiceHtml(tripId: string) {
  const trip = await loadTrip(tripId);
  const inv = currentInvoice(trip);
  if (!inv) throw new HttpError(404, 'NOT_FOUND', 'No invoice has been sent for this shipment yet.');
  const [carrier, shipper] = await Promise.all([
    prisma.company.findUnique({ where: { id: inv.carrierId } }),
    prisma.company.findUnique({ where: { id: trip.shipperId } }),
  ]);
  const row = (label: string, v: number | null) => `<tr><td>${esc(label)}</td><td class="r">${rupees(v)}</td></tr>`;
  const route = [trip.pickupAddress?.city ?? trip.lane?.origin, trip.dropAddress?.city ?? trip.lane?.destination].filter(Boolean).join(' to ');
  const lr = trip.documents.find((d) => d.kind === 'LR' && !d.isVoid);
  const page = `<section class="page">
<h1>${esc(carrier?.name ?? 'Carrier')}</h1>
<div class="muted">${[carrier?.address, carrier?.gstin ? `GSTIN: ${carrier.gstin}` : '', carrier?.phone ? `Ph: ${carrier.phone}` : ''].filter(Boolean).map(esc).join(' · ')}</div>
<h2>INVOICE ${esc(inv.number)}</h2>
<table><tr><td><div class="l">Invoice date</div>${esc(day(inv.createdAt))}</td><td><div class="l">Due date</div>${esc(day(inv.dueDate))}</td><td><div class="l">Status</div>${esc(STATUS[inv.status] ?? inv.status)}</td></tr>
<tr><td><div class="l">Billed to</div>${esc(shipper?.name ?? '—')}</td><td><div class="l">Shipment</div>${esc(trip.number)}${trip.reference ? ` · Ref ${esc(trip.reference)}` : ''}</td><td><div class="l">LR no. / route</div>${esc(lr?.number ?? '—')} · ${esc(route || '—')}</td></tr></table>
<table class="amt"><thead><tr><th>Description</th><th class="r">Amount</th></tr></thead><tbody>
${row('Freight', toNumber(inv.freight))}${toNumber(inv.detention) ? row('Detention', toNumber(inv.detention)) : ''}${toNumber(inv.claimDeduction) ? row('Claim deduction', -(toNumber(inv.claimDeduction) ?? 0)) : ''}
</tbody><tfoot><tr><td>Total</td><td class="r">${rupees(toNumber(inv.total))}</td></tr></tfoot></table>
${inv.status === 'PAID' ? `<p>Paid on ${esc(day(inv.paidAt))}${inv.paymentMode ? ` by ${esc(inv.paymentMode)}` : ''}${inv.paymentRef ? `, ref ${esc(inv.paymentRef)}` : ''}.</p>` : ''}
${inv.status === 'QUERIED' && inv.queryReason ? `<p>Query: ${esc(inv.queryReason)}</p>` : ''}
</section>`;
  const style = `body{font-family:Arial,Helvetica,sans-serif;color:#17202a;margin:0;background:#eef0f4;font-size:13px}.page{background:#fff;max-width:760px;margin:16px auto;padding:20px 22px;border:2px solid #17202a;box-sizing:border-box}h1{font-size:20px;margin:0 0 4px;text-transform:uppercase}.muted{color:#4b5563}h2{text-align:center;font-size:15px;letter-spacing:.06em;border-top:2px solid #17202a;margin:12px 0 10px;padding-top:10px}table{width:100%;border-collapse:collapse;margin-bottom:10px}td,th{border:1px solid #6b7280;padding:6px 8px;text-align:left;vertical-align:top}.l{font-size:11px;color:#4b5563}.r{text-align:right}th{background:#f3f4f6}tfoot td{font-weight:700}@media print{body{background:#fff}}`;
  return `<!doctype html><html lang="en"><head>${DOC_CSP}<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Invoice ${esc(inv.number)}</title><style>${style}</style></head><body>${page}</body></html>`;
}
