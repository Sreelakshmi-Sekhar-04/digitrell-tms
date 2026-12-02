import { asyncHandler } from '../../../utils/async-handler';
import { actorOf, bodyOf, companyOf, userOf } from '../../../utils/request.utils';
import {
  decideInvoiceApproval,
  pendingInvoiceApprovals,
  remindPayment,
  sendInvoice,
} from '../execution/invoice.service';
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
  const items = userOf(req).roles.includes('OWNER') ? await pendingInvoiceApprovals(companyOf(req)) : [];
  res.json({ count: items.length, items });
});

const decideApproval = (approve: boolean) =>
  asyncHandler(async (req, res) => {
    const reason = parseApprovalDecision(bodyOf(req));
    res.json({
      ok: true,
      ...(await decideInvoiceApproval(req.params.id, companyOf(req), actorOf(req), approve, reason)),
    });
  });
export const approve = decideApproval(true);
export const reject = decideApproval(false);
