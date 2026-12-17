import { Validator } from '../../../validation/validator';
import { getTripDetail, listTrips } from '../../trips/trip.service';
import { listApprovals } from '../../approvals/approval.service';
import { MAX_LIST_ITEMS } from '../assistant.constants';
import { BOOKING_TOOLS } from './booking.tools';
import { BILLING_TOOLS } from './billing.tools';
import { SMART_BOOKING_TOOLS } from './smart-booking.tools';
import { peopleNames, tripIdByNumber, tripNumbers } from './tool.helpers';
import type { Tool, ToolContext } from '../assistant.types';
import { toApprovalList, toQuoteList, toTripBrief, toTripSearchResult } from '../assistant.mapper';

const TABS = ['all', 'action', 'transit', 'delivered', 'closed'] as const;
const NUMBER_ARG = {
  type: 'object',
  properties: { number: { type: 'string', description: 'Shipment number as shown in the app, e.g. SH-1042' } },
  required: ['number'],
};

async function tripOf(ctx: ToolContext, args: Record<string, unknown>) {
  const id = await tripIdByNumber(ctx.companyId, args.number);
  const trip = (await getTripDetail(ctx.companyId, ctx.user.role, id)).trip;
  ctx.trips?.set(trip.number, trip.id);
  return trip;
}

export const SHIPPER_TOOLS: Tool[] = [
  {
    spec: {
      name: 'search_trips',
      description:
        "Search the company's shipments. tab: all, action (needs the shipper), transit, delivered or closed. q matches shipment number, reference, material, city, carrier.",
      parameters: {
        type: 'object',
        properties: { tab: { type: 'string', enum: [...TABS] }, q: { type: 'string' } },
      },
    },
    async run(ctx, args) {
      const v = new Validator(args);
      const tab = v.oneOf('tab', 'a tab', TABS, { required: false }) ?? 'all';
      const q = v.text('q', 'the search text', { max: 100 }) ?? '';
      v.done();
      const found = await listTrips(ctx.companyId, { tab, q, laneId: '', days: 0, page: 1 });
      for (const t of found.trips.slice(0, MAX_LIST_ITEMS)) ctx.trips?.set(t.number, t.id);
      return toTripSearchResult(found, await peopleNames(ctx.companyId));
    },
  },
  {
    spec: {
      name: 'get_trip',
      description: 'Status, carrier, amount, truck, POD, invoice, claims and recent activity of one shipment.',
      parameters: NUMBER_ARG,
    },
    async run(ctx, args) {
      const trip = await tripOf(ctx, args);
      return toTripBrief(
        trip,
        await peopleNames(
          ctx.companyId,
          trip.quotes.map((q) => q.carrierId),
        ),
      );
    },
  },
  {
    spec: {
      name: 'list_quotes',
      description: 'The carrier offers/quotes for one shipment: carrier, status, rate and response time.',
      parameters: NUMBER_ARG,
    },
    async run(ctx, args) {
      const trip = await tripOf(ctx, args);
      return toQuoteList(
        trip,
        await peopleNames(
          ctx.companyId,
          trip.quotes.map((q) => q.carrierId),
        ),
      );
    },
  },
  {
    spec: {
      name: 'list_approvals',
      description: 'Everything currently waiting for a shipper decision (invoices, claims, proposed fixes).',
      parameters: { type: 'object', properties: {} },
    },
    async run(ctx) {
      const items = await listApprovals(ctx.companyId);
      // An invoice approval's ref is the invoice number: link the shipment numbers the summaries mention.
      for (const t of await tripNumbers(ctx.companyId, items.map((a) => a.tripId))) ctx.trips?.set(t.number, t.id);
      return toApprovalList(items, await peopleNames(ctx.companyId));
    },
  },
  ...BOOKING_TOOLS,
  ...SMART_BOOKING_TOOLS,
  ...BILLING_TOOLS,
];
