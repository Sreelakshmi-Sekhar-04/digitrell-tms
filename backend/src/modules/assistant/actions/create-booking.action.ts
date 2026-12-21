import { prisma } from '../../../lib/prisma';
import { HttpError } from '../../../errors/http-error';
import { PACKAGE_UNITS } from '../../../constants/master.constants';
import { bodyTypeNames, truckTypeNames } from '../../masters/vehicle-type.service';
import { insertTrip, laneInfo, previewBooking, readBooking, recordNewTrip, type ReadBooking } from '../../trips/booking.service';
import type { ActionDefinition, SummaryLine } from '../assistant.types';
import { matchAddress, option, OPTION_LIMIT, str, where } from '../tools/booking.tools';
import { buildForm } from '../assistant.forms';
import {
  availableModes,
  broadcastText,
  carrierOptions,
  contractText,
  matchCarriers,
  noCarrierMessage,
  MODE_FORM_LABEL,
  MODE_LABEL,
  modeSaid,
  parseMode,
  parseUnit,
  parseWindow,
  QUOTE_WINDOWS,
  toTonnes,
  unitOf,
  unitSaid,
  weightLine,
  weightProblem,
  WEIGHT_UNITS,
  windowLabel,
  type Mode,
} from '../assistant.booking';

/** On the card only: the carriers' free-truck counts are not sent to the AI model (see action.tool.ts). */
const AVAILABILITY_LABEL = 'Truck availability';

/** The booking form's field names, so field errors read the way the model asks the user. */
const FIELD_NAME: Record<string, string> = {
  pickupAddressId: 'pickup',
  dropAddressId: 'drop',
  weightTonnes: 'weight',
  carrierIds: 'carriers',
  quoteWindowHours: 'quoteWindow',
};

const FIELDS = {
  pickup: { type: 'string', description: 'Saved pickup address: its name or city, as listed by list_addresses' },
  drop: { type: 'string', description: 'Saved drop address: its name or city, as listed by list_addresses' },
  pickupDate: { type: 'string', description: 'Pickup date, YYYY-MM-DD' },
  // Read when the tool list is sent, so it follows the TruckType master data.
  get truckType() {
    return { type: 'string', enum: truckTypeNames() };
  },
  // Read when the tool list is sent, so it follows the BodyType master data.
  get bodyType() {
    const names = bodyTypeNames();
    return { type: 'string', description: 'Optional body type of the truck', ...(names.length ? { enum: names } : {}) };
  },
  material: { type: 'string', description: 'What is being moved' },
  packageQty: { type: 'number', description: 'How many packages of the material, a whole number' },
  packageUnit: { type: 'string', enum: [...PACKAGE_UNITS] },
  weight: { type: 'number', description: 'The weight number exactly as the user said it, in the unit given by weightUnit' },
  weightUnit: {
    type: 'string',
    enum: WEIGHT_UNITS.map((u) => u.value),
    description: 'Unit the user said: t (tonnes), kg or lb (pounds). Omit it if they gave a bare number; never assume tonnes',
  },
  sourcingMode: {
    type: 'string',
    enum: ['CONTRACT', 'BROADCAST'],
    description:
      'How to find a carrier: CONTRACT (offer at the contract rate, first to accept wins) or BROADCAST (carriers quote, the user awards). Omit unless the user said it',
  },
  carriers: { type: 'string', description: 'CONTRACT only: the carriers to offer to (names, or "All"); omit for all' },
  quoteWindowHours: { type: 'number', description: `Carrier response time: hours the carriers have to accept (CONTRACT) or quote (BROADCAST), one of ${QUOTE_WINDOWS.join(', ')}; omit for the default` },
  budget: { type: 'number', description: 'Optional budget in rupees' },
  receiverContact: { type: 'string' },
  reference: { type: 'string', description: "The shipper's own reference" },
  notes: { type: 'string' },
  deliveryOrderNo: { type: 'string' },
  reportingAt: { type: 'string', description: 'When the truck must be at the plant, YYYY-MM-DDTHH:mm (India time)' },
};

/** What can drift between the card and Confirm: the contract rates offered, or how many carriers a broadcast reaches. */
const snapshotOf = (b: ReadBooking) =>
  b.sourcingMode === 'CONTRACT'
    ? `contract:${b.chosen.map((c) => `${c.id}@${c.rate}`).join(',')}`
    : `broadcast:${b.broadcast?.count ?? 0}`;

/** Shipper: book a shipment. Same validation, sourcing and audit as the booking screen. */
export const createBookingAction: ActionDefinition = {
  kind: 'CREATE_BOOKING',
  title: 'New booking',
  confirmLabel: 'Confirm booking',
  cardOnly: [AVAILABILITY_LABEL],
  tool: {
    name: 'prepare_booking',
    label: 'Preparing the booking',
    description:
      'Prepare a booking for the user to confirm. Creates nothing: the user must press Confirm on the card. Call it only when pickup, drop, pickupDate, truckType, material, packageQty, packageUnit, weight and reportingAt are known. Pass weightUnit and sourcingMode only if the user said them; if missing the server shows the user a form. Returns what will happen, or problems to ask the user about.',
    parameters: {
      type: 'object',
      properties: FIELDS,
      required: ['pickup', 'drop', 'pickupDate', 'truckType', 'material', 'packageQty', 'packageUnit', 'weight'],
    },
  },

  async prepare(ctx, args) {
    const pickupText = str(args.pickup);
    const dropText = str(args.drop);
    const addresses = await prisma.address.findMany({ where: { companyId: ctx.companyId, isActive: true } });
    const problems: Record<string, unknown>[] = [];
    const resolve = (field: 'pickup' | 'drop', text: string, bad: string) => {
      if (!text) return (problems.push({ field, problem: `Ask the user for the ${field} address.` }), undefined);
      const { address, options } = matchAddress(
        addresses.filter((a) => a.kind !== bad),
        text,
      );
      if (!address)
        problems.push({
          field,
          problem: options.length
            ? `"${text}" matches several saved addresses; ask which one.`
            : `"${text}" is not a saved ${field} address; offer the options or ask again.`,
          options: (options.length ? options : addresses.filter((a) => a.kind !== bad))
            .slice(0, OPTION_LIMIT)
            .map(option),
        });
      return address;
    };
    const pickup = resolve('pickup', pickupText, 'DROP');
    const drop = resolve('drop', dropText, 'PICKUP');

    // Weight: a number and its unit. A bare number is never taken as tonnes.
    const weightRaw = args.weight ?? args.weightTonnes;
    const weight = str(weightRaw) === '' ? NaN : Number(str(weightRaw).replace(',', '.'));
    if (!Number.isFinite(weight)) problems.push({ field: 'weight', problem: 'Ask the user for the weight as a number.' });
    if (problems.length) return { prepared: false, problems };

    // weightTonnes (older callers and tests) is tonnes by definition; otherwise the user must have said the unit.
    const legacy = args.weight === undefined && args.weightTonnes !== undefined;
    let unit = legacy ? ('t' as const) : parseUnit(args.weightUnit);
    if (unit && !legacy && ctx.userText !== undefined && !unitSaid(ctx.userText)) unit = undefined;
    if (unit) {
      const bad = weightProblem(weight, unit);
      if (bad) return { prepared: false, error: bad, fields: { weight: bad } };
    }

    // The same lane lookup the page uses: which carrier searches exist for this route, truck and date.
    const truckType = str(args.truckType);
    const pickupDate = str(args.pickupDate);
    const lane = await laneInfo(ctx.companyId, {
      pickupAddressId: pickup!.id,
      dropAddressId: drop!.id,
      truckType,
      pickupDate,
    });
    const modes = lane.ready ? availableModes(lane) : [];
    const route = `${pickup!.city} → ${drop!.city}, ${truckType}`;
    if (lane.ready && !modes.length)
      return {
        prepared: false,
        error: noCarrierMessage(route),
      };
    let mode: Mode | undefined = parseMode(args.sourcingMode);
    let note = '';
    if (mode && lane.ready && !modes.includes(mode)) {
      note =
        mode === 'CONTRACT'
          ? 'No carriers on contract for this route. Use Broadcast'
          : 'No trucks to broadcast to for this route. Use Contract';
      mode = undefined;
    }

    // CONTRACT: the carriers ticked (all unless the user named some); asked when they chose Contract in the form.
    const list = lane.contract.carriers;
    let chosen = mode === 'CONTRACT' ? matchCarriers(args.carriers, list) : undefined;
    let askCarriers = false;
    if (mode === 'CONTRACT' && !chosen) {
      if (list.length === 1 || (!str(args.carriers) && modeSaid(ctx.userText))) chosen = list;
      else askCarriers = true;
    }
    // Carrier response time (both modes), one of the page's choices; the policy default when not given.
    const windowRaw = str(args.quoteWindowHours);
    const hours = windowRaw ? parseWindow(windowRaw) : undefined;
    if (windowRaw && hours === undefined)
      return { prepared: false, error: `The carrier response time must be one of ${QUOTE_WINDOWS.join(', ')} hours.`, fields: { quoteWindow: 'Choose from the list.' } };
    const budget = Number(str(args.budget).replace(/[,₹\s]/g, ''));

    // Sourcing to validate with: what was chosen, or (while still asking) any one that works, so other errors show first.
    const probe: Mode | undefined = mode ?? modes[0];
    const sourcing: Record<string, unknown> = {};
    if (probe === 'CONTRACT') (sourcing.sourcingMode = 'CONTRACT'), (sourcing.carrierIds = (chosen ?? list).map((c) => c.id));
    if (probe === 'BROADCAST') sourcing.sourcingMode = 'BROADCAST';
    if (mode && hours) sourcing.quoteWindowHours = hours;
    const body = {
      pickupAddressId: pickup!.id,
      dropAddressId: drop!.id,
      pickupDate,
      truckType,
      bodyType: str(args.bodyType),
      material: str(args.material),
      // The booking form takes a list of materials; the assistant books one.
      materials: [{ name: str(args.material), packageQty: args.packageQty, packageUnit: str(args.packageUnit) }],
      // The probe weight only lets the other checks run while the unit is still being asked.
      weightTonnes: unit ? toTonnes(weight, unit) : 1,
      receiverContact: str(args.receiverContact),
      reference: str(args.reference),
      notes: str(args.notes),
      deliveryOrderNo: str(args.deliveryOrderNo),
      reportingAt: str(args.reportingAt),
      ...sourcing,
      ...(Number.isFinite(budget) && budget > 0 ? { budget } : {}),
    };
    // The same validation and preview as POST /bookings/preview.
    let preview;
    try {
      preview = await previewBooking(ctx.companyId, body);
    } catch (e) {
      if (!(e instanceof HttpError)) throw e;
      if (!e.fields) return { prepared: false, error: e.message };
      const fields = Object.fromEntries(Object.entries(e.fields).map(([k, m]) => [FIELD_NAME[k] ?? k, m]));
      // Re-asking the reporting time: hand the model the pickup date so the form carries it (09:00) instead of a blank.
      if (e.fields.reportingAt && body.pickupDate)
        fields.reportingAt = `${e.fields.reportingAt} The pickup date is ${body.pickupDate}: ask again with reportingAt prefilled as ${body.pickupDate}T09:00.`;
      return { prepared: false, error: e.message, fields };
    }

    // Still missing the unit, the carrier search or the carriers: the server shows the form itself, everything known prefilled.
    if (!unit || !mode || askCarriers) {
      const title = note || (askCarriers ? 'Choose carriers' : !unit && !mode ? 'Weight unit and carrier search' : !unit ? 'Weight unit' : MODE_FORM_LABEL);
      const text = (key: string, label: string, value: string) => ({ key, label, kind: 'text', required: false, ...(value ? { value } : {}) });
      const form = await buildForm(ctx, {
        title,
        fields: [
          {
            key: 'sourcingMode',
            label: MODE_FORM_LABEL,
            kind: 'choice',
            options: modes.length ? modes.map((m) => MODE_LABEL[m]) : Object.values(MODE_LABEL),
            ...(mode ? { value: MODE_LABEL[mode] } : {}),
          },
          { key: 'pickup', label: 'Pickup', kind: 'choice', source: 'pickupAddress', value: where(pickup!) },
          { key: 'drop', label: 'Drop', kind: 'choice', source: 'dropAddress', value: where(drop!) },
          { key: 'pickupDate', label: 'Pickup date', kind: 'date', value: pickupDate },
          { key: 'truckType', label: 'Truck type', kind: 'choice', source: 'truckType', value: truckType },
          { key: 'material', label: 'Material', kind: 'text', value: body.material },
          { key: 'packageQty', label: 'Packages', kind: 'number', value: Number(args.packageQty) },
          { key: 'packageUnit', label: 'Package unit', kind: 'choice', source: 'packageUnit', value: str(args.packageUnit) },
          { key: 'weight', label: 'Weight', kind: 'number', value: weight },
          { key: 'weightUnit', label: 'Weight unit', kind: 'choice', options: WEIGHT_UNITS.map((u) => u.label), ...(unit ? { value: unitOf(unit).label } : {}) },
          { key: 'reportingAt', label: 'Reporting time', kind: 'datetime', value: body.reportingAt },
          ...(askCarriers ? [{ key: 'carriers', label: 'Contract carriers', kind: 'multi', options: carrierOptions(list) }] : []),
          {
            key: 'quoteWindow',
            label: 'Carrier response time',
            kind: 'choice',
            required: false,
            options: QUOTE_WINDOWS.map(windowLabel),
            ...(hours ? { value: windowLabel(hours) } : {}),
          },
          { key: 'budget', label: 'Budget', kind: 'number', required: false, unit: '₹', ...(body.budget ? { value: body.budget } : {}) },
          text('receiverContact', 'Receiver contact', body.receiverContact),
          text('reference', 'Reference', body.reference),
          text('deliveryOrderNo', 'Delivery order no.', body.deliveryOrderNo),
          text('notes', 'Notes', body.notes),
        ],
      });
      // After the cap on a built form (12 fields) so it never pushes the carriers question out.
      const bodyForm = await buildForm(ctx, {
        title,
        fields: [{ key: 'bodyType', label: 'Body type', kind: 'choice', source: 'bodyType', required: false, value: body.bodyType }],
      });
      if (form && bodyForm) form.fields.push(...bodyForm.fields);
      if (form && ctx.shown) ctx.shown.form = form;
      return {
        prepared: false,
        problems: [{ field: 'form', problem: 'A form asking the user for the missing details is already on screen. Say nothing more and do not call request_details.' }],
      };
    }

    const lines: SummaryLine[] = [
      { label: 'Pickup', value: where(pickup!) },
      { label: 'Drop', value: where(drop!) },
      { label: 'Pickup date', value: body.pickupDate },
      { label: 'Truck', value: body.truckType },
      ...(body.bodyType ? [{ label: 'Body type', value: body.bodyType }] : []),
      { label: 'Material', value: `${body.material} (${Number(args.packageQty)} ${str(args.packageUnit)})` },
      { label: 'Weight', value: weightLine(weight, unit) },
    ];
    const optional: [string, string][] = [
      ['Receiver contact', body.receiverContact],
      ['Reference', body.reference],
      ['Delivery order no.', body.deliveryOrderNo],
      ['Reporting at', body.reportingAt.replace('T', ' ')],
      ['Notes', body.notes],
      ['Budget', body.budget ? `₹${body.budget.toLocaleString('en-IN')}` : ''],
    ];
    for (const [label, value] of optional) if (value) lines.push({ label, value });
    // What is known about free trucks right now; informs the card, is not part of what Confirm re-checks.
    lines.push({ label: AVAILABILITY_LABEL, value: preview.availability.text });
    let offerSnapshot: string;
    if ('offeredTo' in preview) {
      lines.push({ label: 'Carrier search', value: contractText(preview.offeredTo, preview.respondHours) });
      offerSnapshot = `contract:${preview.offeredTo.map((c) => `${c.id}@${c.rate}`).join(',')}`;
    } else {
      lines.push({ label: 'Carrier search', value: broadcastText(preview.respondHours) });
      offerSnapshot = `broadcast:${'broadcastCount' in preview ? preview.broadcastCount : 0}`;
    }
    return { payload: body, lines, offerSnapshot };
  },

  /** The date, contracts or addresses may have changed since the card was shown: the carriers and rates must be the same. */
  async stale(ctx, payload, offerSnapshot) {
    const b = await readBooking(payload, ctx.companyId, { reportingRequired: true, sourcing: true });
    return snapshotOf(b) !== (offerSnapshot ?? null);
  },

  async confirm(tx, ctx, payload) {
    const booking = await readBooking(payload, ctx.companyId, { reportingRequired: true, sourcing: true });
    const trip = await insertTrip(booking, { id: ctx.user.id, companyId: ctx.companyId }, tx);
    return {
      result: { message: `Booked ${trip.number}`, href: `/shipments/${trip.id}`, tripId: trip.id, tripNumber: trip.number },
      // Audits and the first carrier's notification: the trip exists and is never undone.
      afterCommit: (meta) => recordNewTrip(trip, booking, ctx.user.id, 'assistant', meta),
    };
  },
};
