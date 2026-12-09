import type { Request, Response } from 'express';
import { asyncHandler } from '../../utils/async-handler';
import { companyOf, userOf } from '../../utils/request.utils';
import {
  acknowledgeInsight,
  HISTORY_FILTERS,
  insightHistory,
  openInsights,
  syncInsights,
  type HistoryFilter,
  type Side,
  type Signal,
} from '../../lib/insight-records';

/**
 * Insight feed, history and acknowledge for one side. The side comes from the router (shipper or carrier
 * module), never from the request, and every query is scoped to the caller's company.
 */
export function feedHandlers(side: Side, detect: (companyId: string) => Promise<Signal[]>, wordingPrompt: string) {
  const sync = (req: Request, refresh: boolean) =>
    syncInsights({ companyId: companyOf(req), side, refresh, detect: () => detect(companyOf(req)), wordingPrompt });

  return {
    feed: asyncHandler(async (req: Request, res: Response) => {
      await sync(req, ['1', 'true'].includes(String(req.query.refresh ?? '')));
      res.json(await openInsights(companyOf(req), side));
    }),
    history: asyncHandler(async (req: Request, res: Response) => {
      const f = HISTORY_FILTERS.includes(req.query.status as HistoryFilter)
        ? (req.query.status as HistoryFilter)
        : 'all';
      res.json(await insightHistory(companyOf(req), side, f));
    }),
    acknowledge: asyncHandler(async (req: Request, res: Response) => {
      const out = await acknowledgeInsight(companyOf(req), side, req.params.id!, userOf(req).id);
      if (!out) {
        res.status(404).json({ error: { code: 'NOT_FOUND', message: 'That insight no longer exists.' } });
        return;
      }
      res.json({ insight: out });
    }),
  };
}
