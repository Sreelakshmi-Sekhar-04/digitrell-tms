import type { Response } from 'express';
import { asyncHandler } from '../../utils/async-handler';
import { actorOf, bodyOf, companyOf } from '../../utils/request.utils';
import { prisma } from '../../lib/prisma';
import { notFound } from '../../errors/http-error';
import { getDraft, ownTrip, saveDraft } from './lr-draft.service';
import { lrOverview } from './lr-history.service';
import { lrHtmlOf } from './lr-html.service';
import { lrPdf } from './lr-pdf.service';
import { printIssued, printPreview, readCopy } from './lr-render.service';
import { parseLrDraft } from './lr.validation';

const sendPdf = (res: Response, pdf: Buffer, name: string) => {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${name.replace(/[^A-Za-z0-9._-]/g, '_')}.pdf"`);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(pdf);
};

// ---------- Carrier ----------

/** The LR working copy, created from the shipment on first use, with the live prefill and what is missing. */
export const carrierDraft = asyncHandler(async (req, res) => {
  res.json(await getDraft(req.params.id, companyOf(req)));
});

export const carrierSaveDraft = asyncHandler(async (req, res) => {
  res.json(await saveDraft(req.params.id, companyOf(req), actorOf(req), parseLrDraft(bodyOf(req))));
});

/** State, current LR and the history of voided / reissued LRs. */
export const carrierOverview = asyncHandler(async (req, res) => {
  await ownTrip(req.params.id, companyOf(req));
  res.json(await lrOverview(req.params.id));
});

/** PDF of the issued LR (all copies, or `?copy=CONSIGNOR`). */
export const carrierPdf = asyncHandler(async (req, res) => {
  await ownTrip(req.params.id, companyOf(req));
  const p = await printIssued(req.params.id);
  sendPdf(res, await lrPdf(p, readCopy(req.query.copy)), `LR-${p.number}`);
});

/** The same for the draft, watermarked DRAFT; nothing is issued. `?format=html` returns the print view. */
export const carrierPreview = asyncHandler(async (req, res) => {
  const copy = readCopy(req.query.copy);
  const p = await printPreview(req.params.id, companyOf(req));
  if (req.query.format === 'html') return void res.type('html').send(lrHtmlOf(p, copy));
  sendPdf(res, await lrPdf(p, copy), 'LR-draft');
});

// ---------- Shipper (read only; the shipper must own the shipment) ----------

async function ownShipment(req: Parameters<typeof companyOf>[0], id: string) {
  const t = await prisma.trip.findFirst({ where: { id, shipperId: companyOf(req) }, select: { id: true } });
  if (!t) throw notFound('That shipment no longer exists.');
  return t.id;
}

export const shipperOverview = asyncHandler(async (req, res) => {
  res.json(await lrOverview(await ownShipment(req, req.params.id)));
});

/** The shipper may see the freight: the LR is the consignor's own document. */
export const shipperPdf = asyncHandler(async (req, res) => {
  const id = await ownShipment(req, req.params.id);
  const p = await printIssued(id);
  sendPdf(res, await lrPdf(p, readCopy(req.query.copy), true), `LR-${p.number}`);
});
