import { asyncHandler } from '../../../utils/async-handler';
import { actorOf, companyOf } from '../../../utils/request.utils';
import { acknowledgeFieldReport, scopedReport, sendFieldReportFile } from '../../field-reports/field-report.service';

/** The photo a driver attached to a report on one of this carrier's loads. */
export const file = asyncHandler(async (req, res) => {
  await scopedReport(req.params.reportId, { id: req.params.id, carrierId: companyOf(req) });
  await sendFieldReportFile(res, req.params.reportId);
});

/** The dispatcher has read the driver's report. */
export const acknowledge = asyncHandler(async (req, res) => {
  await acknowledgeFieldReport(req.params.id, companyOf(req), actorOf(req));
  res.json({ ok: true });
});
