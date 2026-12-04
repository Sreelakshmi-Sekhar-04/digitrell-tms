import { prisma } from '../../../lib/prisma';
import { Validator } from '../../../validation/validator';
import { findTripIdByNumber, getTripDetail, listTrips } from '../../trips/trip.service';
import { listApprovals } from '../../approvals/approval.service';
import { MAX_LIST_ITEMS } from '../assistant.constants';
import { BOOKING_TOOLS } from './booking.tools';
import type { Tool, ToolContext } from '../assistant.types';
import { toApprovalList, toQuoteList, toTripBrief, toTripSearchResult } from '../assistant.mapper';

const TABS = ['all', 'action', 'transit', 'delivered', 'closed'] as const;
const NUMBER_ARG = {
  type: 'object',
  properties: { number: { type: 'string', description: 'Trip (shipment) number as shown in the app, e.g. SH-1042' } },
  required: ['number'],
};

async function tripIdByNumber(companyId: string, raw: unknown): Promise<string> {
  const v = new Validator({ number: raw });
  const number = v.text('number', 'the trip number', { required: true, max: 40 });
  v.done();
  return findTripIdByNumber(companyId, number!);
}

async function tripOf(ctx: ToolContext, args: Record<string, unknown>) {
  const id = await tripIdByNumber(ctx.companyId, args.number);
  const trip = (await getTripDetail(ctx.companyId, ctx.user.role, id)).trip;
  ctx.trips?.set(trip.number, trip.id);
  return trip;
}

/**
 * Names to hide from the model: users of the shipper's company and of the carrier companies it works
 * with (plus any carrier on this trip). Loaded by company id; only used to redact, never returned.
 */
async function peopleNames(companyId: string, extraCarrierIds: string[] = []): Promise<string[]> {
  const links = await prisma.shipperCarrier.findMany({ where: { shipperId: companyId }, select: { carrierId: true } });
  const companyIds = [...new Set([companyId, ...links.map((l) => l.carrierId), ...extraCarrierIds])];
  const users = await prisma.user.findMany({ where: { companyId: { in: companyIds } }, select: { name: true } });
  return users.map((u) => u.name);
}

export const SHIPPER_TOOLS: Tool[] = [
  {
    spec: {
      name: 'search_trips',
      description:
        "Search the company's trips. tab: all, action (needs the shipper), transit, delivered or closed. q matches trip number, reference, material, city, carrier.",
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
      description: 'Status, carrier, amount, truck, POD, invoice, claims and recent activity of one trip.',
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
      description: 'The carrier offers/quotes for one trip: carrier, status, rate and response time.',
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
      return toApprovalList(await listApprovals(ctx.companyId), await peopleNames(ctx.companyId));
    },
  },
  ...BOOKING_TOOLS,
];
