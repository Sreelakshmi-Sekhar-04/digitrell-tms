import type { EwbItem, EwbParty } from './eway.provider';

const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const when = (d: Date | null) =>
  d ? d.toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' }) + ' IST' : 'Not yet (vehicle number needed)';

export interface EwbPrint {
  number: string;
  status: string;
  generatedAt: Date | null;
  validUntil: Date | null;
  docType: string;
  docNo: string;
  docDate: string;
  from: EwbParty;
  to: EwbParty;
  items: EwbItem[];
  invoiceValue: number;
  vehicleNo: string | null;
  distanceKm: number | null;
  transporterName: string;
  provider: string | null;
}

const party = (title: string, p: EwbParty) =>
  `<td><div class="l">${title}</div><div class="v">${esc(p.name)}</div><div>${esc(p.addr1)}, ${esc(p.place)} ${esc(p.pincode)}</div><div>GSTIN: ${esc(p.gstin)}</div></td>`;

/** Printable e-way bill page. Mock output: it says so, and carries a QR placeholder instead of the portal's QR. */
export function ewbHtml(e: EwbPrint) {
  const mock = e.provider === 'mock' || e.provider == null;
  const rows = e.items
    .map(
      (i) =>
        `<tr><td>${esc(i.name)}</td><td>${esc(i.hsn)}</td><td class="r">${esc(i.quantity)} ${esc(i.uqc)}</td><td class="r">${esc(i.taxable)}</td></tr>`,
    )
    .join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>E-way bill ${esc(e.number)}</title>
<style>body{font-family:Arial,sans-serif;font-size:13px;color:#17202a;margin:16px}.page{max-width:780px;margin:auto;border:1px solid #17202a;padding:16px}
h1{font-size:18px;margin:0 0 8px}table{width:100%;border-collapse:collapse;margin:8px 0}td,th{border:1px solid #6b7280;padding:5px 7px;vertical-align:top;text-align:left}
.l{font-size:11px;color:#4b5563}.v{font-weight:600}.r{text-align:right}.qr{width:96px;height:96px;border:2px dashed #6b7280;display:flex;align-items:center;justify-content:center;font-size:11px;color:#6b7280}
.banner{background:#b42318;color:#fff;font-weight:700;text-align:center;padding:8px;margin:-16px -16px 12px;letter-spacing:.5px}.wm{position:fixed;top:45%;left:0;right:0;text-align:center;font-size:56px;font-weight:800;color:rgba(180,35,24,.12);transform:rotate(-20deg);pointer-events:none}
.top{display:flex;justify-content:space-between;gap:16px}.mock{color:#b42318;font-size:11px}.st{font-weight:700}
@media print{body{margin:0}}</style></head><body>${mock ? '<div class="wm">MOCK - NOT VALID</div>' : ''}<div class="page">${mock ? '<div class="banner">MOCK &ndash; NOT A VALID E-WAY BILL</div>' : ''}
<div class="top"><div><h1>E-WAY BILL</h1><div class="v" style="font-size:16px">${esc(e.number)}</div><div class="st">Status: ${esc(e.status)}</div>${mock ? '<div class="mock">TEST - mock e-way bill, not valid. Not a government document.</div>' : ''}</div><div class="qr">QR placeholder</div></div>
<table><tr><td><div class="l">Generated</div><div class="v">${esc(when(e.generatedAt))}</div></td><td><div class="l">Valid until</div><div class="v">${esc(when(e.validUntil))}</div></td><td><div class="l">Distance</div><div class="v">${esc(e.distanceKm ?? '-')} km</div></td></tr>
<tr><td><div class="l">Document</div><div class="v">${esc(e.docType)} ${esc(e.docNo)}</div></td><td><div class="l">Document date</div><div class="v">${esc(e.docDate)}</div></td><td><div class="l">Invoice value</div><div class="v">Rs ${esc(e.invoiceValue)}</div></td></tr></table>
<table><tr>${party('From', e.from)}${party('To', e.to)}</tr></table>
<table><tr><th>Goods</th><th>HSN</th><th class="r">Quantity</th><th class="r">Taxable value</th></tr>${rows}</table>
<table><tr><td><div class="l">Vehicle (Part-B)</div><div class="v">${esc(e.vehicleNo ?? 'Not given yet')}</div></td><td><div class="l">Transporter</div><div class="v">${esc(e.transporterName)}</div></td></tr></table>
</div></body></html>`;
}
