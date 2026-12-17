import { prisma } from '../../../lib/prisma';
import { HttpError } from '../../../errors/http-error';
import { DIMENSION_UNITS, PACKAGE_UNITS } from '../../../constants/master.constants';
import {
  bodyTypeNames,
  checkTruckFit,
  inferHandling,
  recommendTruck,
  refreshVehicleMasters,
  truckTypeNames,
  type TruckRecommendation,
} from '../../masters/vehicle-type.service';
import { insertTrip, laneInfo, previewBooking, readBooking, recordNewTrip, type ReadBooking } from '../../trips/booking.service';
import { broadcastEligible } from '../../tender/sourcing.service';
import { inr } from '../../../utils/format.utils';
import { istToday } from '../../../utils/date.utils';
import { buildForm } from '../assistant.forms';
import type { ActionDefinition, ActionSelect, ActionSwitch, SummaryLine } from '../assistant.types';
import { carrierNotes } from '../assistant.carrier-review';
import { matchAddress, option, OPTION_LIMIT, str, where } from '../tools/booking.tools';
import {
  availableModes,
  matchCarriers,
  nextPickupSlots,
  suggestPackages,
  noCarrierMessage,
  parseMode,
  parsePickupSlot,
  parseUnit,
  parseWindow,
  QUOTE_WINDOWS,
  toTonnes,
  weightLine,
  weightProblem,
  WEIGHT_UNITS,
  unitOf,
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
  pickupAt: { type: 'string', description: 'Pickup date and time (the truck reports then), YYYY-MM-DDTHH:mm India time. With only a date, pass pickupDate instead and the server uses 09:00' },
  pickupDate: { type: 'string', description: 'Pickup date, YYYY-MM-DD, only when the user gave no time' },
  // Read when the tool list is sent, so it follows the TruckType master data.
  get truckType() {
    return {
      type: 'string',
      enum: truckTypeNames(),
      description: 'Only when the user named a truck type. Omit it otherwise: the server recommends the smallest suitable one from the weight',
    };
  },
  // Read when the tool list is sent, so it follows the BodyType master data.
  get bodyType() {
    const names = bodyTypeNames();
    return { type: 'string', ...(names.length ? { enum: names } : {}), description: 'Only when the user asked for a body type; the server picks one for refrigerated or oversized cargo' };
  },
  refrigerated: { type: 'boolean', description: 'True if the cargo needs temperature control; false if the user says it does not. Omit if unsure: the server infers it from the material' },
  hazardous: { type: 'boolean', description: 'True if the cargo is hazardous; false if the user says it is not' },
  oversized: { type: 'boolean', description: 'True if the cargo is oversized or over-dimensional; false if the user says it is not' },
  temperature: { type: 'string', description: 'Required temperature range for refrigerated cargo, as the user said it, e.g. "2-8 C"' },
  hazardClass: { type: 'string', description: 'Hazard class or UN number for hazardous cargo, as the user said it' },
  dimensions: {
    type: 'object',
    description: 'Per-package size, required for oversized cargo',
    properties: {
      length: { type: 'number' },
      width: { type: 'number' },
      height: { type: 'number' },
      unit: { type: 'string', enum: [...DIMENSION_UNITS] },
    },
  },
  material: { type: 'string', description: 'What is being moved' },
  packageQty: { type: 'number', description: 'Only if the user said it ("200 bags"): a whole number. Otherwise omit: the server suggests one' },
  packageUnit: { type: 'string', enum: [...PACKAGE_UNITS], description: 'Only if the user said it. Otherwise omit: the server suggests one' },
  weight: { type: 'number', description: 'The weight number exactly as the user said it, in the unit given by weightUnit' },
  weightUnit: {
    type: 'string',
    enum: WEIGHT_UNITS.map((u) => u.value),
    description: 'Unit the user said: t (tonnes), kg or lb (pounds). Omit if they gave a bare number: tonnes is used and shown',
  },
  sourcingMode: {
    type: 'string',
    enum: ['CONTRACT', 'BROADCAST'],
    description:
      'Only when the user asked for it ("make it broadcast"). Omit otherwise: the server uses Contract when the route has carriers with a valid rate card, else Broadcast',
  },
  carriers: { type: 'string', description: 'CONTRACT only: the carriers to offer to (names, or "All"); omit for all' },
  quoteWindowHours: { type: 'number', description: `BROADCAST only: hours carriers have to quote, one of ${QUOTE_WINDOWS.join(', ')}; omit for the default` },
  budget: { type: 'number', description: 'Optional budget in rupees' },
  receiverContact: { type: 'string' },
  reference: { type: 'string', description: "The shipper's own reference" },
  notes: { type: 'string' },
  deliveryOrderNo: { type: 'string' },
  reportingAt: { type: 'string', description: 'Only if the user gave a reporting time different from the pickup time, YYYY-MM-DDTHH:mm' },
};

/** Per-package dimensions the model passed, or undefined when any part is missing or the unit is unknown. */
function readDimensions(raw: unknown) {
  if (!raw || typeof raw !== 'object') return undefined;
  const d = raw as Record<string, unknown>;
  const [length, width, height] = [d.length, d.width, d.height].map((x) => Number(str(x).replace(',', '.')));
  const unit = str(d.unit).toLowerCase();
  if (![length, width, height].every((n) => Number.isFinite(n) && n > 0) || !(DIMENSION_UNITS as readonly string[]).includes(unit)) return undefined;
  return { length, width, height, unit };
}

/** true/false from a boolean or the words yes/no; `inferred` when the model said nothing. */
const flagOf = (v: unknown, inferred: boolean) => (typeof v === 'boolean' ? v : /^(true|yes)$/i.test(str(v)) ? true : /^(false|no)$/i.test(str(v)) ? false : inferred);

/** The hour the truck is asked to report when the user gave a date only: shown on the card as a default. */
const DEFAULT_REPORTING_TIME = '09:00';
const MAX_BROADCAST_NAMES = 8;

/** What can drift between the card and Confirm: the contract rates offered, or how many carriers a broadcast reaches. */
const snapshotOf = (b: ReadBooking) =>
  b.sourcingMode === 'CONTRACT'
    ? `contract:${b.chosen.map((c) => `${c.id}@${c.rate}`).sort().join(',')}`
    : `broadcast:${(b.broadcast?.carriers ?? []).map((c) => c.carrierId).sort().join(",")}`;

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
      'Prepare a booking for the user to confirm. Creates nothing: the user must press Confirm on the card. Call it as soon as pickup, drop, material, pickupAt (date and time) and weight are known; never ask for anything else. The server fills in the rest and marks it as suggested on the card: truck (recommended from the weight), package count and unit, Contract or Broadcast, the carriers and the quote window. Pass truckType, packageQty, packageUnit, sourcingMode, carriers or quoteWindowHours only when the user asked for them (for example "make it broadcast", "use 32ft", "200 bags"); the card is then prepared again. Cargo that needs temperature control, is hazardous or oversized needs one extra answer (temperature, hazardClass or dimensions); the result tells you which. Returns what will happen, or problems to ask the user about.',
    parameters: {
      type: 'object',
      properties: FIELDS,
      required: ['pickup', 'drop', 'material', 'weight'],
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

    // Weight: a number; the unit is tonnes unless the user chose another (shown beside the weight on the card and form).
    const weightRaw = args.weight ?? args.weightTonnes;
    const weight = str(weightRaw) === '' ? NaN : Number(str(weightRaw).replace(',', '.'));
    if (!Number.isFinite(weight)) problems.push({ field: 'weight', problem: 'Ask the user for the weight as a number.' });
    const legacy = args.weight === undefined && args.weightTonnes !== undefined;
    const unit = legacy ? 't' : (parseUnit(args.weightUnit) ?? 't');

    // Pickup date and time: one value; a date alone gets the default time.
    // A slot label from the form ("Fri, 18 Dec · 9:00 am") is turned into the exact time here, never by the model.
    const pickupAtRaw = parsePickupSlot(str(args.pickupAt)) ?? str(args.pickupAt);
    const dateOnly = str(args.pickupDate) || (/^\d{4}-\d{2}-\d{2}$/.test(pickupAtRaw) ? pickupAtRaw : '');
    const timeDefault = !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(pickupAtRaw) && !str(args.reportingAt);
    const pickupAt = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(pickupAtRaw) ? pickupAtRaw : dateOnly ? `${dateOnly}T${DEFAULT_REPORTING_TIME}` : '';
    if (!pickupAt) problems.push({ field: 'pickupAt', problem: 'Ask the user for the pickup date and time.' });
    const pickupDate = pickupAt.slice(0, 10);
    const reportingAt = str(args.reportingAt) || pickupAt;

    // Special handling: what the material suggests unless the model or user said otherwise; each needs one answer.
    await refreshVehicleMasters();
    const material = str(args.material);
    if (!material) problems.push({ field: 'material', problem: 'Ask the user what is being moved.' });
    const guess = inferHandling(material);
    const refrigerated = flagOf(args.refrigerated, guess.refrigerated);
    const hazardous = flagOf(args.hazardous, guess.hazardous);
    const oversized = flagOf(args.oversized, guess.oversized);
    // An answer already in the notes (the form carries them back) counts as given.
    const noted = (label: string) => str(args.notes).match(new RegExp(`${label}:\\s*([^.]+)`, 'i'))?.[1]?.trim() ?? '';
    const temperature = str(args.temperature) || noted('Temperature');
    const hazardClass = str(args.hazardClass) || noted('Hazard class');
    const dimensions = readDimensions(args.dimensions);
    if (refrigerated && !temperature)
      problems.push({ field: 'temperature', problem: 'This cargo needs temperature control. Ask the user for the temperature range to keep (for example 2-8 C). If it does not need it, call again with refrigerated=false.' });
    if (hazardous && !hazardClass)
      problems.push({ field: 'hazardClass', problem: 'This cargo looks hazardous. Ask the user for the hazard class or UN number. If it is not hazardous, call again with hazardous=false.' });
    if (oversized && !dimensions)
      problems.push({ field: 'dimensions', problem: 'This cargo looks oversized. Ask the user for the length, width and height of one package and the unit (cm, m or ft). If it is not oversized, call again with oversized=false.' });
    if (problems.length) return { prepared: false, problems };

    // Shows the five-question form again with the reason in plain words (the server writes the sentence; the model adds nothing).
    const askAgain = async (title: string, why: string, v: { pickupAt: string | undefined; weight: number | undefined }) => {
      // The pickup time is one of the next few slots, unless a specific time was already given (kept as is).
      const slots = nextPickupSlots();
      const hit = v.pickupAt ? slots.find((s) => s.iso === v.pickupAt) : undefined;
      const pickupField =
        v.pickupAt && !hit
          ? { key: 'pickupAt', label: 'Pickup date and time', kind: 'datetime', value: v.pickupAt }
          : { key: 'pickupAt', label: 'Pickup date and time', kind: 'choice', options: slots.map((s) => s.label), ...(hit ? { value: hit.label } : {}) };
      const form = await buildForm(ctx, {
        title,
        fields: [
          { key: 'pickup', label: 'Pickup', kind: 'choice', source: 'pickupAddress', value: where(pickup!) },
          { key: 'drop', label: 'Drop', kind: 'choice', source: 'dropAddress', value: where(drop!) },
          { key: 'material', label: 'Material', kind: 'text', value: material },
          pickupField,
          { key: 'weight', label: 'Weight', kind: 'number', ...(v.weight !== undefined ? { value: v.weight } : {}) },
          { key: 'weightUnit', label: 'Weight unit', kind: 'choice', options: WEIGHT_UNITS.map((u) => u.label), value: unitOf(unit).label },
        ],
      });
      if (form && ctx.shown) (ctx.shown.form = form), (ctx.shown.lead = why);
      return {
        prepared: false as const,
        problems: [{ field: title, problem: `${why} A form is already on screen. Say nothing more and do not call request_details.` }],
      };
    };

    // A pickup time that has already passed (India time): say why and show the form again with a valid time.
    const nowIst = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 16);
    // With an explicit reporting time (the guided booking) that is the time that must not be past; the pickup default is only a placeholder.
    if ((str(args.reportingAt) ? reportingAt : pickupAt) < nowIst) {
      const today = istToday();
      const when = pickupAt.slice(0, 10) === today ? 'today' : `on ${pickupAt.slice(0, 10)}`;
      const say = (iso: string) => {
        const h = Number(iso.slice(11, 13));
        const m = iso.slice(14, 16);
        return `${h % 12 || 12}${m === '00' ? '' : `:${m}`} ${h < 12 ? 'am' : 'pm'}`;
      };
      const why = `Looks like ${say(pickupAt)} ${when} has already gone by. Here are the next available times to choose from, or just tell me a different time.`;
      return askAgain('Pickup time', why, { pickupAt: undefined, weight });
    }

    // A weight that cannot be booked (over the limit, or more than any truck carries): explain with real figures and ask for the weight again.
    const bad = weightProblem(weight, unit);
    const weightKg = toTonnes(weight, unit) * 1000;
    if (bad || (!str(args.truckType) && weightKg > 0 && !recommendTruck(weightKg, { refrigerated, hazardous, oversized, dimensions }).suitable)) {
      const rec = recommendTruck(weightKg, { refrigerated, hazardous, oversized, dimensions });
      const biggest = rec.suitable ? '' : ` ${rec.reason}`;
      const why =
        weightKg > 0
          ? `${weightLine(weight, unit)} is more than one truck can carry.${biggest || ` ${bad}`} Did you mean a different weight (for example if ${weight} was a count of ${material || 'packages'})? Tell me the weight for one truck, and any further trucks can be booked as separate loads.`
          : `${bad} What weight should I book?`;
      return askAgain('Weight', why, { pickupAt, weight: undefined });
    }

    // Truck: the one the user named (checked against its recorded capacity), else the smallest suitable one with carriers on this route.
    let truckType = str(args.truckType);
    let bodyType = str(args.bodyType);
    let fitWarning = '';
    let recommended: Extract<TruckRecommendation, { suitable: true }> | undefined;
    const laneFor = (truck: string) =>
      laneInfo(ctx.companyId, { pickupAddressId: pickup!.id, dropAddressId: drop!.id, truckType: truck, pickupDate });
    let lane: Awaited<ReturnType<typeof laneInfo>>;
    if (truckType) {
      if (!truckTypeNames().includes(truckType))
        return { prepared: false, error: `"${truckType}" is not a truck type we offer.`, fields: { truckType: `Choose one of: ${truckTypeNames().join(', ')}.` } };
      fitWarning = checkTruckFit(truckType, weightKg).warning ?? '';
      lane = await laneFor(truckType);
    } else {
      const rec = recommendTruck(weightKg, { refrigerated, hazardous, oversized, dimensions });
      if (!rec.suitable) return { prepared: false, error: `No suitable truck: ${rec.reason} Tell the user; do not name a truck type of your own.` };
      recommended = rec;
      bodyType ||= rec.bodyType ?? '';
      // Every fitting truck in size order: the smallest one that has a carrier to ask on this route.
      truckType = rec.primary.name;
      lane = await laneFor(truckType);
      for (const t of rec.fits) {
        const l = t.name === rec.primary.name ? lane : await laneFor(t.name);
        if (!l.ready || availableModes(l).length) {
          (truckType = t.name), (lane = l);
          if (t.name !== rec.primary.name)
            recommended = { ...rec, primary: t, reason: `${rec.primary.label} has no carrier on this route; larger than needed for ${weightLine(weight, unit)}` };
          break;
        }
      }
    }
    const modes = lane.ready ? availableModes(lane) : [];
    if (lane.ready && !modes.length) {
      // Which truck types the route does have carriers for, so the user can choose one of them.
      const served: string[] = [];
      for (const name of truckTypeNames()) {
        const l = await laneFor(name);
        if (l.ready && availableModes(l).length) served.push(name);
      }
      return {
        prepared: false,
        error: served.length
          ? `No carrier can be asked for ${pickup!.city} → ${drop!.city} with ${truckType ? (recommended ? 'any truck that fits' : truckType) : 'this truck'} on ${pickupDate}. This route has carriers for: ${served.join(', ')}. Tell the user and offer these truck types (check the weight fits).`
          : noCarrierMessage(`${pickup!.city} → ${drop!.city}`),
      };
    }

    // Carrier search: what the user asked for if the route allows it, else Contract when carriers have a valid rate card, else Broadcast.
    let mode: Mode | undefined = parseMode(args.sourcingMode);
    let modeNote = '';
    if (mode && !modes.includes(mode)) {
      modeNote = mode === 'CONTRACT' ? 'No carriers on contract for this route, so Broadcast is used.' : 'No trucks to broadcast to for this route, so Contract is used.';
      mode = undefined;
    }
    const modeAuto = !mode;
    mode ??= modes.includes('CONTRACT') ? 'CONTRACT' : 'BROADCAST';
    const list = lane.contract.carriers;
    const chosen = mode === 'CONTRACT' ? (matchCarriers(args.carriers, list) ?? list) : undefined;
    const windowRaw = str(args.quoteWindowHours);
    const hours = windowRaw ? parseWindow(windowRaw) : undefined;
    if (mode === 'BROADCAST' && windowRaw && hours === undefined)
      return { prepared: false, error: `The quote window must be one of ${QUOTE_WINDOWS.join(', ')} hours.`, fields: { quoteWindow: 'Choose from the list.' } };
    const budget = Number(str(args.budget).replace(/[,₹\s]/g, ''));

    // Packages: the user's, else a suggestion.
    const sug = await suggestPackages(ctx.companyId, material, weightKg);
    const qtyGiven = str(args.packageQty) !== '';
    const unitGiven = str(args.packageUnit) !== '';
    const packageQty = qtyGiven ? args.packageQty : sug.qty;
    const packageUnit = unitGiven ? str(args.packageUnit) : sug.unit;

    const userNotes = str(args.notes);
    const notes = [
      userNotes,
      temperature && !/temperature:/i.test(userNotes) && `Temperature: ${temperature}`,
      hazardClass && !/hazard class:/i.test(userNotes) && `Hazard class: ${hazardClass}`,
    ]
      .filter(Boolean)
      .join('. ');
    const body = {
      pickupAddressId: pickup!.id,
      dropAddressId: drop!.id,
      pickupDate,
      truckType,
      ...(bodyType ? { bodyType } : {}),
      ...(oversized ? { oversized: true } : {}),
      material,
      // The booking form takes a list of materials; the assistant books one.
      materials: [{ name: material, packageQty, packageUnit, ...(oversized && dimensions ? { dimensions } : {}) }],
      weightTonnes: toTonnes(weight, unit),
      receiverContact: str(args.receiverContact),
      reference: str(args.reference),
      notes,
      deliveryOrderNo: str(args.deliveryOrderNo),
      reportingAt,
      sourcingMode: mode,
      ...(mode === 'CONTRACT' ? { carrierIds: chosen!.map((c) => c.id) } : hours ? { quoteWindowHours: hours } : {}),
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
      if (e.fields.reportingAt || e.fields.pickupDate) fields.pickupAt = 'Ask the user for a pickup date and time that is not in the past.';
      return { prepared: false, error: e.message, fields };
    }

    const suggested = ' (suggested)';
    const lines: SummaryLine[] = [
      { label: 'Pickup', value: where(pickup!) },
      { label: 'Drop', value: where(drop!) },
      { label: 'Material', value: material },
      // A reporting time given on its own (the guided steps) keeps its own line, so date and time can each be changed there.
      ...(str(args.reportingAt)
        ? [{ label: 'Pickup date', value: pickupDate }, { label: 'Reporting at', value: reportingAt.replace('T', ' ') }]
        : [{ label: 'Pickup date', value: `${pickupAt.replace('T', ' ')}${timeDefault ? ` (default ${DEFAULT_REPORTING_TIME}; say if you want another time)` : ''}` }]),
      { label: 'Weight', value: weightLine(weight, unit) },
      recommended
        ? {
            label: 'Truck',
            value: `${recommended.primary.label}${recommended.primary.capacity ? ` (${recommended.primary.capacity})` : ''}${suggested}: ${recommended.reason}. Name another truck type to change it.`,
          }
        : { label: 'Truck', value: body.truckType },
      ...(fitWarning ? [{ label: 'Check truck', value: `${fitWarning} You can still confirm, or ask to change the truck.` }] : []),
      ...(body.bodyType ? [{ label: 'Body type', value: body.bodyType }] : []),
      { label: 'Packages', value: `${Number(packageQty)} ${packageUnit}${qtyGiven && unitGiven ? '' : `${suggested}: ${qtyGiven || unitGiven ? 'partly ' : ''}${sug.basis}`}` },
      ...(oversized && dimensions ? [{ label: 'Package size', value: `${dimensions.length} x ${dimensions.width} x ${dimensions.height} ${dimensions.unit}` }] : []),
    ];
    const optional: [string, string][] = [
      ['Receiver contact', body.receiverContact],
      ['Reference', body.reference],
      ['Delivery order no.', body.deliveryOrderNo],
      ['Notes', body.notes],
      ['Budget', body.budget ? `₹${body.budget.toLocaleString('en-IN')}` : ''],
    ];
    for (const [label, value] of optional) if (value) lines.push({ label, value });
    // What is known about free trucks right now; informs the card, is not part of what Confirm re-checks.
    lines.push({ label: AVAILABILITY_LABEL, value: preview.availability.text });
    let offerSnapshot: string;
    // The carriers the booking would go to, each with a one-line review from this shipper's own history; the user can untick any.
    let options: { id: string; name: string; detail: string }[];
    if ('offeredTo' in preview) {
      lines.push({
        label: 'Carrier search',
        value: `Contract${modeAuto ? suggested : ''}: offered at the contract rate, first to accept wins.${modeNote ? ` ${modeNote}` : ''}${modeAuto && modes.includes('BROADCAST') ? ' Say "make it broadcast" to ask for quotes instead.' : ''}`,
      });
      options = preview.offeredTo.map((c) => ({
        id: c.id,
        name: c.name,
        detail: `${inr(c.rate)} · contract rate${c.transitDays ? ` · ${c.transitDays} day transit` : ''}`,
      }));
      offerSnapshot = `contract:${preview.offeredTo.map((c) => `${c.id}@${c.rate}`).sort().join(',')}`;
    } else {
      const respond = 'respondHours' in preview ? preview.respondHours : (hours ?? 0);
      lines.push({
        label: 'Carrier search',
        value: `Broadcast${modeAuto ? suggested : ''}: carriers quote within ${windowLabel(respond)} and you choose; nothing is awarded automatically.${modeNote ? ` ${modeNote}` : ''}`,
      });
      const eligible = await broadcastEligible(ctx.companyId, pickup!.city, drop!.city, truckType, pickupDate);
      options = eligible.carriers.map((c) => ({ id: c.carrierId, name: c.carrierName, detail: 'will be asked for a quote' }));
      offerSnapshot = `broadcast:${eligible.carriers.map((c) => c.carrierId).sort().join(',')}`;
    }
    const reviews = await carrierNotes(ctx.companyId, options.map((o) => o.id));
    const select: ActionSelect = {
      key: 'carriers',
      label: 'Carriers to ask',
      min: 1,
      options: options.map((o) => ({ ...o, ...(reviews.get(o.id) ?? {}), selected: true })),
    };
    // One-tap switch to the other way of finding carriers, offered only when it has carriers (the server re-prepares the card).
    let alt: ActionSwitch | undefined;
    if (mode === 'CONTRACT') {
      const b = await broadcastEligible(ctx.companyId, pickup!.city, drop!.city, truckType, pickupDate);
      if (b.carriers.length) alt = { mode: 'BROADCAST', label: 'Make it broadcast' };
    } else if (modes.includes('CONTRACT') && lane.contract.carriers.length) alt = { mode: 'CONTRACT', label: 'Use contract rates' };
    // What re-preparing needs: the same arguments, with the pickup time already resolved to an exact time.
    const keep = { ...args, pickupAt };
    return { payload: body, lines, offerSnapshot, select, args: keep, ...(alt ? { switch: alt } : {}) };
  },

  /** The date, contracts or addresses may have changed since the card was shown: the carriers and rates must be the same. */
  async stale(ctx, payload, offerSnapshot) {
    const b = await readBooking(payload, ctx.companyId, { reportingRequired: true, sourcing: true });
    return snapshotOf(b) !== (offerSnapshot ?? null);
  },

  /** `selected` = the carrier ids the user left ticked on the card (undefined = all, as before). Only they get the offer or invite. */
  async confirm(tx, ctx, payload, selected) {
    let body = payload;
    // Contract: the offers go to the ticked carriers only (readBooking re-checks each still has a valid rate).
    if (selected && Array.isArray(payload.carrierIds)) {
      const kept = (payload.carrierIds as string[]).filter((id) => selected.includes(id));
      if (!kept.length) throw new HttpError(400, 'INVALID_SELECTION', 'Pick at least one carrier');
      body = { ...payload, carrierIds: kept };
    }
    const booking = await readBooking(body, ctx.companyId, { reportingRequired: true, sourcing: true });
    // Everyone the booking would have gone to, then only the ticked ones.
    const everyone: { id: string; name: string }[] =
      booking.sourcingMode === 'BROADCAST' && booking.broadcast
        ? booking.broadcast.carriers.map((c) => ({ id: c.carrierId, name: c.carrierName }))
        : booking.chosen.map((c) => ({ id: c.id, name: c.name }));
    if (selected) {
      if (booking.sourcingMode === 'BROADCAST' && booking.broadcast) {
        booking.broadcast.carriers = booking.broadcast.carriers.filter((c) => selected.includes(c.carrierId));
        booking.broadcast.count = booking.broadcast.carriers.length;
      } else if (booking.chosen.some((c) => !selected.includes(c.id))) {
        // Fail closed: never offer to a carrier the user did not leave ticked.
        throw new HttpError(409, 'ACTION_STALE', 'The carriers changed since the card; ask the assistant to prepare it again.');
      }
    }
    const sent = selected ? everyone.filter((c) => selected.includes(c.id)) : everyone;
    if (!sent.length) throw new HttpError(400, 'INVALID_SELECTION', 'Pick at least one carrier');
    const left = everyone.filter((c) => !sent.some((s) => s.id === c.id));
    const trip = await insertTrip(booking, { id: ctx.user.id, companyId: ctx.companyId }, tx);
    const label = (l: { id: string; name: string }[]) => l.map((c) => `${c.name} (${c.id})`).join(', ');
    return {
      result: { message: `Booked ${trip.number}`, href: `/shipments/${trip.id}`, tripId: trip.id, tripNumber: trip.number },
      // Audits and the first carrier's notification: the trip exists and is never undone. The audit records who was asked and who was unticked.
      afterCommit: (meta) =>
        recordNewTrip(trip, booking, ctx.user.id, 'assistant', {
          ...meta,
          carriersSelected: label(sent),
          carriersUnticked: label(left),
        }),
    };  },
};
