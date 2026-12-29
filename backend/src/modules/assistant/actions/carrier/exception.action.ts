import { createHash } from 'crypto';
import { prisma } from '../../../../lib/prisma';
import { badRequest } from '../../../../errors/http-error';
import type { Db } from '../../../trips/trip.tx';
import { inr } from '../../../../utils/format.utils';
import { formatTruckNumber } from '../../../../utils/carrier.utils';
import {
  previewProposal,
  proposeCarrierFixTx,
  reportProblemTx,
  resumeTripTx,
  type ProposalInput,
} from '../../../carrier/execution/on-road.service';
import { EXCEPTION_KINDS, FIX_KINDS } from '../../../trips/exception.service';
import { openException } from '../../../trips/trip.mapper';
import type { ActionDefinition, SummaryLine, ToolContext, ToolError } from '../../assistant.types';
import { str } from '../../tools/booking.tools';
import {
  ROLE,
  actorOf,
  dateTimeArg,
  istText,
  loadByNumber,
  loadLines,
  needRole,
  pickOne,
  resultFor,
  staleLoad,
  stateSignature,
  wrongState,
} from './carrier.shared';

const NUMBER = { type: 'string', description: 'Shipment number, e.g. SH-1042' };
const FIX_FIELDS = {
  fix: { type: 'string', enum: [...FIX_KINDS], description: 'SWAP the truck, WAIT, REPAIR or TRANSHIP' },
  fixLabel: { type: 'string', description: 'Short description of the fix, up to 120 characters' },
  newEta: { type: 'string', description: 'New expected arrival at the drop, YYYY-MM-DDTHH:mm (India time)' },
  extraCost: { type: 'number', description: 'Extra cost in rupees, 0 if none' },
  payer: { type: 'string', enum: ['CARRIER', 'SHIPPER'], description: 'Who pays the extra cost' },
  swapTruck: { type: 'string', description: 'For SWAP: registration number of the new truck' },
  swapDriver: { type: 'string', description: 'For SWAP: name of the driver' },
};

/** What is stored for a fix: plain JSON (the date as an ISO string; the swap by ids). */
type StoredFix = {
  fix: ProposalInput['fix'];
  label: string;
  newEta: string | null;
  extraCost: number;
  payer: ProposalInput['payer'];
  swap: { truckId: string; driverId: string } | null;
};
const toInput = (f: StoredFix): ProposalInput => ({
  ...f,
  newEta: f.newEta ? new Date(f.newEta) : null,
  swap: f.swap ? { ...f.swap, override: null } : null,
});

/** Reads and checks a fix from the model's flat arguments; lines describe it for the card. A swap never carries an override. */
async function readFix(
  ctx: ToolContext,
  tripId: string,
  args: Record<string, unknown>,
  required: boolean,
): Promise<{ fix: StoredFix; lines: SummaryLine[] } | ToolError | null> {
  const fixKind = str(args.fix).toUpperCase();
  if (!fixKind && !required) return null;
  if (!(FIX_KINDS as readonly string[]).includes(fixKind))
    throw badRequest(`fix must be one of ${FIX_KINDS.join(', ')}.`);
  const label = str(args.fixLabel).slice(0, 120);
  if (!label) throw badRequest('Ask the user to describe the fix (fixLabel).');
  const cost = Number(str(args.extraCost) || 0);
  if (!Number.isFinite(cost) || cost < 0) throw badRequest('extraCost must be an amount in rupees, 0 or more.');
  const payer = str(args.payer).toUpperCase() || 'CARRIER';
  if (payer !== 'CARRIER' && payer !== 'SHIPPER') throw badRequest('payer must be CARRIER or SHIPPER.');
  const eta = dateTimeArg(args.newEta, 'newEta');
  let swap: StoredFix['swap'] = null;
  const lines: SummaryLine[] = [{ label: 'Fix', value: `${fixKind}: ${label}` }];
  if (fixKind === 'SWAP') {
    const [trucks, drivers] = await Promise.all([
      prisma.truck.findMany({ where: { carrierId: ctx.companyId, isActive: true }, orderBy: { number: 'asc' } }),
      prisma.driver.findMany({ where: { carrierId: ctx.companyId, isActive: true }, orderBy: { name: 'asc' } }),
    ]);
    const t = pickOne(
      trucks,
      str(args.swapTruck),
      (x) => [x.number, formatTruckNumber(x.number)],
      'truck',
      (x) => formatTruckNumber(x.number),
    );
    if ('prepared' in t) return t;
    const d = pickOne(
      drivers,
      str(args.swapDriver),
      (x) => [x.name],
      'driver',
      (x) => x.name,
    );
    if ('prepared' in d) return d;
    swap = { truckId: t.item.id, driverId: d.item.id };
    lines.push(
      { label: 'New truck', value: formatTruckNumber(t.item.number) },
      { label: 'New driver', value: d.item.name },
    );
  }
  const fix: StoredFix = { fix: fixKind as StoredFix['fix'], label, newEta: eta || null, extraCost: cost, payer, swap };
  // The swap passes the same assignment rules as the screen; papers that lapsed block it (no override here).
  await previewProposal(tripId, ctx.companyId, actorOf(ctx), toInput(fix));
  if (eta) lines.push({ label: 'New ETA', value: istText(eta) });
  if (cost > 0)
    lines.push({
      label: 'Extra cost',
      value: `${inr(cost)}, paid by ${payer === 'SHIPPER' ? 'the shipper (needs their approval)' : 'you'}`,
    });
  return { fix, lines };
}

const isErr = (x: unknown): x is ToolError => !!x && typeof x === 'object' && 'prepared' in x;

/** Report a problem on the road; the trip goes on hold unless it is a plain delay. The fix may come with it. */
export const reportProblemAction: ActionDefinition = {
  kind: 'REPORT_PROBLEM',
  title: 'Report a problem',
  confirmLabel: 'Report problem',
  tool: {
    name: 'prepare_report_problem',
    label: 'Preparing the problem report',
    description:
      'Prepare reporting a problem on a shipment that is on the road (BREAKDOWN, ACCIDENT, DELAY or OTHER), optionally with the fix (fix, fixLabel, newEta, extraCost, payer; for SWAP also swapTruck and swapDriver). Changes nothing: the user must press Confirm on the card. A cost charged to the shipper waits for the shipper to approve.',
    parameters: {
      type: 'object',
      properties: {
        number: NUMBER,
        kind: { type: 'string', enum: [...EXCEPTION_KINDS] },
        description: { type: 'string', description: 'What happened, up to 200 characters' },
        ...FIX_FIELDS,
      },
      required: ['number', 'kind', 'description'],
    },
  },
  async prepare(ctx, args) {
    needRole(ctx, ROLE.run);
    const { trip, state, mine } = await loadByNumber(ctx, args.number);
    if (!mine || trip.status !== 'IN_TRANSIT') throw wrongState('Problems can be reported for a shipment on the road.');
    const kind = str(args.kind).toUpperCase();
    if (!(EXCEPTION_KINDS as readonly string[]).includes(kind))
      throw badRequest(`kind must be one of ${EXCEPTION_KINDS.join(', ')}.`);
    const description = str(args.description).slice(0, 200);
    if (!description) throw badRequest('Ask the user what happened.');
    const f = await readFix(ctx, trip.id, args, false);
    if (isErr(f)) return f;
    const lines = [...loadLines(state), { label: 'Problem', value: `${kind}: ${description}` }, ...(f?.lines ?? [])];
    return {
      payload: { tripId: trip.id, number: trip.number, kind, description, fix: f?.fix ?? null },
      lines,
      offerSnapshot: stateSignature(state),
    };
  },
  stale: (ctx, payload, snapshot, db) => staleLoad(ctx, payload, snapshot, undefined, db),
  async confirm(tx, ctx, payload) {
    needRole(ctx, ROLE.run);
    const fix = payload.fix as StoredFix | null;
    const r = await reportProblemTx(tx, String(payload.tripId), ctx.companyId, actorOf(ctx), {
      kind: String(payload.kind) as (typeof EXCEPTION_KINDS)[number],
      description: String(payload.description),
      proposal: fix ? toInput(fix) : null,
    });
    return {
      afterCommit: r.after,
      result: resultFor(
        { id: String(payload.tripId), number: String(payload.number) },
        `Problem reported for ${payload.number}`,
      ),
    };
  },
};

/** The problem, its state and the fix itself: a card is stale once any of the three changes. */
const problemSignature = (ex: { id: string; status: string; proposal: unknown }) =>
  `${ex.id}|${ex.status}|${createHash('sha256').update(JSON.stringify(ex.proposal ?? null)).digest('hex')}`;

/** Read through the claiming transaction with the row locked, so what is compared is what the action then acts on. */
async function staleProblem(id: string, snapshot: string | undefined, db: Db = prisma) {
  await db.$queryRaw`SELECT id FROM "TripException" WHERE id = ${id} FOR UPDATE`;
  const ex = await db.tripException.findUnique({ where: { id } });
  return !ex || problemSignature(ex) !== snapshot;
}

/** The open problem on a load (the screen's "propose a fix" target), or a 409. */
function openProblem(trip: Parameters<typeof openException>[0], statuses: string[], message: string) {
  const ex = openException(trip);
  if (!ex || !statuses.includes(ex.status)) throw wrongState(message);
  return ex;
}

/** Propose (or replace) the fix for an open problem. A cost charged to the shipper waits for the shipper's decision. */
export const proposeFixAction: ActionDefinition = {
  kind: 'PROPOSE_FIX',
  title: 'Propose a fix',
  confirmLabel: 'Propose fix',
  tool: {
    name: 'prepare_propose_fix',
    label: 'Preparing the fix',
    description:
      'Prepare proposing (or replacing) the fix for the open problem on a shipment that is on hold. Changes nothing: the user must press Confirm on the card.',
    parameters: {
      type: 'object',
      properties: { number: NUMBER, ...FIX_FIELDS },
      required: ['number', 'fix', 'fixLabel'],
    },
  },
  async prepare(ctx, args) {
    needRole(ctx, ROLE.run);
    const { trip, state, mine } = await loadByNumber(ctx, args.number);
    if (!mine) throw wrongState(`${trip.number} is not assigned to your company.`);
    const ex = openProblem(
      trip,
      ['OPEN', 'AWAITING_SHIPPER', 'REJECTED'],
      `${trip.number} has no open problem to propose a fix for.`,
    );
    const f = await readFix(ctx, trip.id, args, true);
    if (isErr(f) || !f) return f ?? { prepared: false, error: 'Describe the fix.' };
    return {
      payload: { tripId: trip.id, number: trip.number, exceptionId: ex.id, fix: f.fix },
      lines: [...loadLines(state), { label: 'Problem', value: `${ex.kind}: ${ex.description}` }, ...f.lines],
      offerSnapshot: problemSignature(ex),
    };
  },
  stale: (_ctx, payload, snapshot, db) => staleProblem(String(payload.exceptionId), snapshot, db),
  async confirm(tx, ctx, payload) {
    needRole(ctx, ROLE.run);
    const after = await proposeCarrierFixTx(
      tx,
      String(payload.exceptionId),
      ctx.companyId,
      actorOf(ctx),
      toInput(payload.fix as StoredFix),
    );
    return {
      afterCommit: after,
      result: resultFor(
        { id: String(payload.tripId), number: String(payload.number) },
        `Fix proposed for ${payload.number}`,
      ),
    };
  },
};

/** The fix is done: back on the road. After a swap the new truck and driver are checked again by the service. */
export const resolveProblemAction: ActionDefinition = {
  kind: 'RESOLVE_PROBLEM',
  title: 'Resume the shipment',
  confirmLabel: 'Resume shipment',
  tool: {
    name: 'prepare_resolve_problem',
    label: 'Preparing to resume the shipment',
    description:
      'Prepare resuming a shipment that is on hold once its fix is done (the fix must be approved or need no approval). Changes nothing: the user must press Confirm on the card.',
    parameters: {
      type: 'object',
      properties: { number: NUMBER, newEta: FIX_FIELDS.newEta },
      required: ['number'],
    },
  },
  async prepare(ctx, args) {
    needRole(ctx, ROLE.run);
    const { trip, state, mine } = await loadByNumber(ctx, args.number);
    if (!mine) throw wrongState(`${trip.number} is not assigned to your company.`);
    const ex = openProblem(
      trip,
      ['OPEN', 'APPROVED', 'AWAITING_SHIPPER', 'REJECTED'],
      `${trip.number} has no open problem.`,
    );
    const p = ex.proposal as { label?: string } | null;
    if (!p?.label) throw wrongState('Propose a fix first.');
    if (ex.status === 'AWAITING_SHIPPER') throw wrongState('The shipper has not approved this fix yet.');
    if (ex.status === 'REJECTED') throw wrongState('The shipper rejected this fix. Propose another.');
    const newEta = dateTimeArg(args.newEta, 'newEta');
    const lines = [
      ...loadLines(state),
      { label: 'Problem', value: `${ex.kind}: ${ex.description}` },
      { label: 'Fix done', value: p.label },
    ];
    if (newEta) lines.push({ label: 'New ETA', value: istText(newEta) });
    return {
      payload: { tripId: trip.id, number: trip.number, exceptionId: ex.id, newEta, swapped: (p as { fix?: string }).fix === 'SWAP' },
      lines,
      offerSnapshot: problemSignature(ex),
    };
  },
  stale: (_ctx, payload, snapshot, db) => staleProblem(String(payload.exceptionId), snapshot, db),
  async confirm(tx, ctx, payload) {
    needRole(ctx, ROLE.run);
    const eta = str(payload.newEta);
    const after = await resumeTripTx(tx, String(payload.exceptionId), ctx.companyId, actorOf(ctx), {
      newEta: eta ? new Date(eta) : null,
    });
    return {
      afterCommit: after,
      result: {
        ...resultFor({ id: String(payload.tripId), number: String(payload.number) }, `${payload.number} is back on the road`),
        ...(payload.swapped ? { swapped: true } : {}),
      },
    };
  },
};
