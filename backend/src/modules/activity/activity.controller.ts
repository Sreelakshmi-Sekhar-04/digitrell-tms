import { asyncHandler } from '../../utils/async-handler';
import { companyOf } from '../../utils/request.utils';
import { sendCsv } from '../insights/csv.utils';
import * as activityService from './activity.service';

export const list = asyncHandler(async (req, res) => {
  res.json(await activityService.listActivity(companyOf(req), req.query));
});

export const exportCsv = asyncHandler(async (req, res) => {
  sendCsv(res, 'activity-log.csv', await activityService.activityCsvRows(companyOf(req), req.query));
});
