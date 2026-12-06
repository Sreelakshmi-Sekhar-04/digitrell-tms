import { asyncHandler } from '../../../utils/async-handler';
import { actorOf, bodyOf, companyOf, userOf } from '../../../utils/request.utils';
import {
  decideInvoiceApproval,
  pendingInvoiceApprovals,
  remindPayment,
  sendInvoice,
} from '../execution/invoice.service';
import { prisma } from '../../../lib/prisma';
import { APPROVAL_KIND_DRIVER_ADVANCE } from '../../../constants/carrier.constants';
import { decideAdvanceApproval, pendingAdvanceApprovals } from '../execution/advance.service';
import * as loadService from './load.service';
import { parseApprovalDecision, parseInvoice } from './load.validation';

// ---------- Phase 6: billing ----------

/** Send the invoice (amounts are computed: award + detention - accepted claims). Body: { detention? }. Above the limit, non-owners get { sent: false, approvalId } and the owner decides. */
export const invoice = asyncHandler(async (req, res) => {
  const carrierId = companyOf(req);
  await loadService.loadFor(req.params.id, carrierId);
  const input = parseInvoice(bodyOf(req));
  res.json({ ok: true, ...(await sendInvoice(req.params.id, carrierId, actorOf(req), input)) });
});

export const remind = asyncHandler(async (req, res) => {
  const carrierId = companyOf(req);
  await loadService.loadFor(req.params.id, carrierId);
  await remindPayment(req.params.id, carrierId, actorOf(req));
  res.json({ ok: true });
});

// ---------- Approvals (owner: invoices above the limit) ----------

export const approvals = asyncHandler(async (req, res) => {
  const [invoices, advances] = await Promise.all([
    userOf(req).roles.includes('OWNER') ? pendingInvoiceApprovals(companyOf(req)) : [],
    pendingAdvanceApprovals(companyOf(req), actorOf(req)),
  ]);
  const items = [...invoices, ...advances].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  res.json({ count: items.length, items });
});

const decideApproval = (approve: boolean) =>
  asyncHandler(async (req, res) => {
    const reason = parseApprovalDecision(bodyOf(req));
    // Routed by kind: a driver advance is decided by the owner or accounts, an invoice by the owner.
    const row = await prisma.approval.findFirst({
      where: { id: req.params.id, companyId: companyOf(req) },
      select: { kind: true },
    });
    const decide = row?.kind === APPROVAL_KIND_DRIVER_ADVANCE ? decideAdvanceApproval : decideInvoiceApproval;
    res.json({ ok: true, ...(await decide(req.params.id, companyOf(req), actorOf(req), approve, reason)) });
  });
export const approve = decideApproval(true);
export const reject = decideApproval(false);
