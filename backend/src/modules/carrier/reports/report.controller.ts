import type { Request } from 'express';
import { badRequest } from '../../../errors/http-error';
import { asyncHandler } from '../../../utils/async-handler';
import { companyOf } from '../../../utils/request.utils';
import { sendCsv } from '../../insights/csv.utils';
import { carrierReport, REPORT_PERIODS, reportRows, type ReportPeriod } from './report.service';

function reportFor(req: Request) {
  const period = req.query.period ?? 'month';
  if (!REPORT_PERIODS.includes(period as ReportPeriod)) {
    const message = `Choose a period: ${REPORT_PERIODS.join(', ')}.`;
    throw badRequest(message, { period: message });
  }
  const moneyOnly = !req.user!.roles.some((r) => r === 'OWNER' || r === 'TRAFFIC_MANAGER');
  return carrierReport(companyOf(req), period as ReportPeriod, moneyOnly);
}

export const report = asyncHandler(async (req, res) => {
  res.json(await reportFor(req));
});

export const exportCsv = asyncHandler(async (req, res) => {
  const data = await reportFor(req);
  sendCsv(res, `carrier-report-${data.period.key}.csv`, reportRows(data));
});
