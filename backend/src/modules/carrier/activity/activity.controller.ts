import type { Request } from 'express';
import { badRequest } from '../../../errors/http-error';
import { asyncHandler } from '../../../utils/async-handler';
import { companyOf } from '../../../utils/request.utils';
import { sendCsv } from '../../insights/csv.utils';
import { activityCsvRows, carrierActivity, PAGE, TRUNCATED_NOTE, type ActivityFilter } from './activity.service';

const CHOICES = {
  who: ['all', 'team', 'others'],
  type: ['all', 'shipments', 'money', 'fleet', 'settings'],
  days: ['1', '7', '30', '90'],
};
const DEFAULTS = { who: 'all', type: 'all', days: '7' };

function choice(req: Request, key: keyof typeof CHOICES) {
  const v = req.query[key] ?? DEFAULTS[key];
  if (typeof v !== 'string' || !CHOICES[key].includes(v)) {
    const message = `Choose ${key}: ${CHOICES[key].join(', ')}.`;
    throw badRequest(message, { [key]: message });
  }
  return v;
}

function entriesFor(req: Request) {
  const q = req.query.q ?? '';
  if (typeof q !== 'string' || q.length > 20) {
    throw badRequest('Enter a shipment number.', { q: 'Enter a shipment number.' });
  }
  const filter = {
    q: q.trim(),
    who: choice(req, 'who'),
    type: choice(req, 'type'),
    days: Number(choice(req, 'days')),
  } as ActivityFilter;
  const invoices = req.user!.roles.some((r) => r === 'OWNER' || r === 'ACCOUNTS');
  return carrierActivity(companyOf(req), filter, invoices);
}

export const list = asyncHandler(async (req, res) => {
  const page = Math.max(1, Math.floor(Number(req.query.page)) || 1);
  const { entries: all, truncated } = await entriesFor(req);
  res.json({
    page,
    pageSize: PAGE,
    total: all.length,
    note: truncated ? TRUNCATED_NOTE : null,
    entries: all.slice((page - 1) * PAGE, page * PAGE),
  });
});

export const exportCsv = asyncHandler(async (req, res) => {
  sendCsv(res, 'activity-log.csv', activityCsvRows(await entriesFor(req)));
});
