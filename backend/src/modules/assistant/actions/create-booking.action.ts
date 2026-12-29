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
} from '../../masters/vehicle-type.service';
import { broadcastFree, insertTrip, laneInfo, nearestFreeDays, previewBooking, readBooking, recordNewTrip, tooHeavyMessage, longDeliveryDay, type ReadBooking } from '../../trips/booking.service';
import { dayLabel, FREE_DAYS_SHOWN, noFreeMessage } from '../../trips/availability.service';
import { deliveryProblem, deliveryText, parseDeliveryAt } from '../../trips/delivery-time';
import { Validator } from '../../../validation/validator';
import { inr } from '../../../utils/format.utils';
import { istToday } from '../../../utils/date.utils';
import { buildForm } from '../assistant.forms';
import type { ActionDefinition, ActionSelect, ActionSwitch, SummaryLine } from '../assistant.types';
import { carrierNotes } from '../assistant.carrier-review';
import { capacityLeftText } from '../../masters/capacity.service';
import { carriedBefore, learnedTrucks, quickPackages, type LearnedTruck } from '../assistant.learned';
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
  carriers: { type: 'string', description: 'CONTRACT only: the one carrier to offer to (a name); omit for the recommended one. A contract enquiry goes to one carrier only' },
  quoteWindowHours: { type: 'number', description: `Carrier response time: hours the carriers have to accept (CONTRACT) or quote (BROADCAST), one of ${QUOTE_WINDOWS.join(', ')}; omit for the default` },
  budget: { type: 'number', description: 'Optional budget in rupees' },
  receiverContact: { type: 'string' },
  reference: { type: 'string', description: "The shipper's own reference" },
  notes: { type: 'string' },
  deliveryOrderNo: { type: 'string' },
  reportingAt: { type: 'string', description: 'Only if the user gave a reporting time different from the pickup time, YYYY-MM-DDTHH:mm' },
  expectedDeliveryAt: { type: 'string', description: 'Only when the user said when the goods must be delivered, YYYY-MM-DDTHH:mm India time (a date alone if no time was said). Never ask for it and never copy the suggestion from a card: the server suggests one' },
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

/** What the one-step form says beside a required answer that is missing or unknown. */
const QUICK_MISSING: Record<string, string> = {
  pickup: 'Choose a saved pickup address.',
  drop: 'Choose a saved drop address.',
  material: 'Enter the material.',
  weight: 'Enter the weight.',
  pickupAt: 'Choose the pickup date and time.',
};
const quickRefusal = (field: string, error: string) => ({ prepared: false as const, error, fields: { [field]: error } });

/** The hour the truck is asked to report when the user gave a date only: shown on the card as a default. */
const DEFAULT_REPORTING_TIME = '09:00';
const MAX_BROADCAST_NAMES = 8;

/** What can drift between the card and Confirm: the contract rates offered, or how many carriers a broadcast reaches. */
const snapshotOf = (b: ReadBooking) =>
  b.sourcingMode === 'CONTRACT'
    ? `contract:${b.chosen.map((c) => `${c.id}@${c.rate}`).sort().join(',')}`
    : `broadcast:${(b.broadcast?.carriers ?? []).map((c) => c.carrierId).sort().join(",")}`;

/**
 * Stale when the carriers or rates differ from the card, except that carriers which have no free truck and driver any more
 * are simply dropped (the booking says so); a carrier the card never showed, or a changed rate, still makes it stale.
 */
const driftedFrom = (b: ReadBooking, offerSnapshot: string | undefined) => {
  const now = snapshotOf(b);
  if (now === (offerSnapshot ?? null)) return false;
  if (!offerSnapshot || offerSnapshot.split(':')[0] !== now.split(':')[0]) return true;
  const was = new Set(offerSnapshot.slice(offerSnapshot.indexOf(':') + 1).split(',').filter(Boolean));
  const current = now.slice(now.indexOf(':') + 1).split(',').filter(Boolean);
  const busy = new Set(b.leftOut.map((c) => c.id));
  return current.some((t) => !was.has(t)) || [...was].some((t) => !current.includes(t) && !busy.has(t.split('@')[0]!));
};

/** Shipper: book a shipment. Same validation, sourcing and audit as the booking screen. */
export const createBookingAction: ActionDefinition = {
  kind: 'CREATE_BOOKING',
  title: 'New booking',
  confirmLabel: 'Confirm booking',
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
    // One-step booking (kept with the card, so a re-prepared card follows the same rules): suggest, never ask.
    const quick = ctx.quick === true || args.quick === true;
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

    if (quick && pickup && drop && pickup.id === drop.id) return quickRefusal('drop', 'Drop must differ from pickup.');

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
    if (!quick && refrigerated && !temperature)
      problems.push({ field: 'temperature', problem: 'This cargo needs temperature control. Ask the user for the temperature range to keep (for example 2-8 C). If it does not need it, call again with refrigerated=false.' });
    if (!quick && hazardous && !hazardClass)
      problems.push({ field: 'hazardClass', problem: 'This cargo looks hazardous. Ask the user for the hazard class or UN number. If it is not hazardous, call again with hazardous=false.' });
    if (!quick && oversized && !dimensions)
      problems.push({ field: 'dimensions', problem: 'This cargo looks oversized. Ask the user for the length, width and height of one package and the unit (cm, m or ft). If it is not oversized, call again with oversized=false.' });
    if (problems.length) {
      if (!quick) return { prepared: false, problems };
      const fields = Object.fromEntries(problems.map((p) => [p.field === 'pickupAt' ? 'reportingAt' : String(p.field), QUICK_MISSING[String(p.field)] ?? 'Check this detail.']));
      return { prepared: false, error: Object.values(fields).join(' '), fields };
    }
    // Oversized goods are booked with their size, which the one step does not ask: the card says so instead.
    const oversizedBooking = oversized && !(quick && !dimensions);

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
      if (quick) return quickRefusal('reportingAt', 'That pickup time has already passed. Choose a later one.');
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
      if (quick) {
        const over = weightKg > 0 && !rec.suitable;
        return quickRefusal('weight', over ? `${weightLine(weight, unit)} is more than one truck can carry. ${rec.reason} Enter the weight for one truck.` : bad);
      }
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
    let learned: LearnedTruck | undefined;
    // The user's own delivery time only: without it the suggestion follows the pickup time.
    const deliveryGiven = Array.isArray(args.autoFilled) && args.autoFilled.includes('expectedDeliveryAt') ? '' : str(args.expectedDeliveryAt);
    const reportingTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(reportingAt) ? new Date(`${reportingAt}:00+05:30`) : null;
    const givenTime = parseDeliveryAt(new Validator({}), deliveryGiven || null);
    const given = givenTime && !deliveryProblem(givenTime, reportingTime ?? new Date(`${pickupDate}T00:00:00+05:30`)) ? givenTime : null;
    const laneFor = (truck: string, delivery = given) =>
      laneInfo(ctx.companyId, {
        pickupAddressId: pickup!.id,
        dropAddressId: drop!.id,
        truckType: truck,
        pickupDate,
        weightTonnes: weightKg / 1000,
        reportingAt,
        ...(delivery ? { expectedDeliveryAt: deliveryText(delivery) } : {}),
      });
    let lane: Awaited<ReturnType<typeof laneInfo>>;
    if (truckType) {
      if (!truckTypeNames().includes(truckType))
        return { prepared: false, error: `"${truckType}" is not a truck type we offer.`, fields: { truckType: `Choose one of: ${truckTypeNames().join(', ')}.` } };
      fitWarning = checkTruckFit(truckType, weightKg).warning ?? '';
      lane = await laneFor(truckType);
    } else {
      const rec = recommendTruck(weightKg, { refrigerated, hazardous, oversized, dimensions });
      if (!rec.suitable) return { prepared: false, error: `No suitable truck: ${rec.reason} Tell the user; do not name a truck type of your own.` };
      // The trucks this company usually books here come first, then every fitting truck in size order: the first with a carrier to ask.
      const usual = await learnedTrucks(ctx.companyId, {
        pickupAddressId: pickup!.id,
        dropAddressId: drop!.id,
        material,
        weightKg,
        fits: rec.fits.map((t) => t.name),
      });
      truckType = rec.primary.name;
      lane = await laneFor(truckType);
      const order = [...usual.map((u) => rec.fits.find((t) => t.name === u.truckType)!), ...rec.fits.filter((t) => !usual.some((u) => u.truckType === t.name))];
      for (const t of order) {
        const l = t.name === rec.primary.name ? lane : await laneFor(t.name);
        if (!l.ready || availableModes(l).length) {
          (truckType = t.name), (lane = l);
          learned = usual.find((u) => u.truckType === t.name);
          break;
        }
      }
      // None of them has a carrier: a truck this company already used here for such a load, with the capacity warning on the card.
      if (quick && lane.ready && !availableModes(lane).length) {
        for (const name of await carriedBefore(ctx.companyId, { pickupAddressId: pickup!.id, dropAddressId: drop!.id, weightKg })) {
          if (!truckTypeNames().includes(name)) continue;
          const l = await laneFor(name);
          if (!availableModes(l).length) continue;
          (truckType = name), (lane = l);
          fitWarning = checkTruckFit(name, weightKg).warning ?? '';
          break;
        }
      }
      // What the goods need comes first (a reefer), then the body usually booked with that truck.
      bodyType ||= rec.bodyType ?? (learned?.bodyType && bodyTypeNames().includes(learned.bodyType) ? learned.bodyType : '');
    }
    const modes = lane.ready ? availableModes(lane) : [];
    // Carriers exist for the route but none can take the load that day: the weight, or no free truck and driver (then offer
    // the nearest free days). With no truck named, every truck type that suits the goods is looked at.
    if (lane.ready && !modes.length) {
      const truckSaid = str(args.truckType) !== '' && !(Array.isArray(args.autoFilled) && args.autoFilled.includes('truckType'));
      // Every truck that suits these goods at any weight.
      const small = recommendTruck(1, { refrigerated, hazardous, oversized, dimensions });
      const types = small.suitable ? small.fits.map((t) => t.name) : truckTypeNames();
      const search = { mode: 'BROADCAST' as const, origin: pickup!.city, destination: drop!.city, day: pickupDate, weight: weightKg / 1000, reportingAt: reportingTime, given };
      let freeDays = lane.unavailable?.freeDays ?? [];
      if (!truckSaid) {
        const each: string[] = [];
        for (const t of types) each.push(...(await nearestFreeDays(ctx.companyId, { ...search, truckType: t })));
        freeDays = [...new Set(each)].sort().slice(0, FREE_DAYS_SHOWN);
      }
      const heavy = freeDays.length
        ? null
        : await tooHeavyMessage(ctx.companyId, search, truckSaid ? truckType : null, truckSaid ? truckTypeNames() : types, weightLine(weight, unit));
      if (heavy) return { prepared: false, error: heavy, fields: { weight: heavy } };
      if (freeDays.length || lane.unavailable) {
        const until = await longDeliveryDay(ctx.companyId, { ...search, truckType });
        const text = noFreeMessage(truckSaid ? truckType : null, pickupDate, freeDays, until);
        return {
          prepared: false,
          error: text,
          fields: { reportingAt: text },
          freeDays: freeDays.map((d) => ({ date: d, label: dayLabel(d) })),
        };
      }
    }
    if (lane.ready && !modes.length) {
      // Which truck types the route does have carriers for, so the user can choose one of them.
      const served: string[] = [];
      for (const name of truckTypeNames()) {
        const l = await laneFor(name);
        if (l.ready && availableModes(l).length) served.push(name);
      }
      if (quick) {
        const route = `${pickup!.city} → ${drop!.city}`;
        return quickRefusal(
          str(args.truckType) ? 'truckType' : 'drop',
          served.length
            ? `No carrier is available for ${route} with ${str(args.truckType) ? truckType : `a truck that carries ${weightLine(weight, unit)}`} on that date. This route has carriers for: ${served.join(', ')}.`
            : noCarrierMessage(route),
        );
      }
      return {
        prepared: false,
        error: served.length
          ? `No carrier can be asked for ${pickup!.city} → ${drop!.city} with ${str(args.truckType) || 'any truck that fits'} on ${pickupDate}. This route has carriers for: ${served.join(', ')}. Tell the user and offer these truck types (check the weight fits).`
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
    // Contract: one carrier only. The one the user named, else the recommended one, else the lowest rate (the list is cheapest first).
    const named = matchCarriers(args.carriers, list);
    const chosen = mode === 'CONTRACT' && list.length ? [(named && named.length < list.length ? named[0] : undefined) ?? list.find((c) => c.recommended) ?? list[0]!] : undefined;
    // Carrier response time (both modes), one of the page's choices; the policy default when not given.
    const windowRaw = str(args.quoteWindowHours);
    const hours = windowRaw ? parseWindow(windowRaw) : undefined;
    if (windowRaw && hours === undefined)
      return { prepared: false, error: `The carrier response time must be one of ${QUOTE_WINDOWS.join(', ')} hours.`, fields: { quoteWindow: 'Choose from the list.' } };
    const budget = Number(str(args.budget).replace(/[,₹\s]/g, ''));

    // Packages: the user's, else a suggestion.
    const qtyGiven = str(args.packageQty) !== '';
    const unitGiven = str(args.packageUnit) !== '';
    const sug = !(qtyGiven && unitGiven) ? await quickPackages(ctx.companyId, material, weightKg) : await suggestPackages(ctx.companyId, material, weightKg);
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
      ...(deliveryGiven ? { expectedDeliveryAt: deliveryGiven } : {}),
      pickupAddressId: pickup!.id,
      dropAddressId: drop!.id,
      pickupDate,
      truckType,
      ...(bodyType ? { bodyType } : {}),
      ...(oversizedBooking ? { oversized: true } : {}),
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
      ...(mode === 'CONTRACT' && chosen ? { carrierIds: chosen.map((c) => c.id) } : {}),
      ...(hours ? { quoteWindowHours: hours } : {}),
      ...(Number.isFinite(budget) && budget > 0 ? { budget } : {}),
    };
    // The same validation and preview as POST /bookings/preview.
    let preview;
    try {
      preview = await previewBooking(ctx.companyId, body);
    } catch (e) {
      if (!(e instanceof HttpError)) throw e;
      if (!e.fields) return { prepared: false, error: e.message };
      if (quick) return { prepared: false, error: Object.values(e.fields).join(' '), fields: Object.fromEntries(Object.entries(e.fields).map(([k, m]) => [FIELD_NAME[k] ?? k, m])) };
      const fields = Object.fromEntries(Object.entries(e.fields).map(([k, m]) => [FIELD_NAME[k] ?? k, m]));
      if (e.fields.reportingAt || e.fields.pickupDate) fields.pickupAt = 'Ask the user for a pickup date and time that is not in the past.';
      return { prepared: false, error: e.message, fields };
    }

    // Goods that look special are never asked about in one step: the card says what to add, until the user writes a note.
    const cargoCheck = userNotes
      ? ''
      : [
          refrigerated && 'this looks temperature controlled, so add the temperature range in Notes',
          hazardous && 'this looks hazardous, so add the hazard class or UN number in Notes',
          oversized && !dimensions && 'this looks oversized, so add the package size in Notes',
        ]
          .filter(Boolean)
          .join('; ')
          .replace(/^t/, 'T');
    // The truck, body and packages the server worked out (or took from a past trip) are for the carrier: the shipper's card
    // shows them only when the user said them.
    const autoFilled = Array.isArray(args.autoFilled) ? args.autoFilled : [];
    // The carriers on the card are those free until the delivery time it shows.
    const shown = await laneFor(truckType, preview.expectedDeliveryAt);
    const said = (key: string) => str(args[key]) !== '' && !autoFilled.includes(key);

    const lines: SummaryLine[] = [
      { label: 'Pickup', value: where(pickup!) },
      { label: 'Drop', value: where(drop!) },
      { label: 'Material', value: material },
      // One line for the day and time the truck reports (the guided steps give the time on its own; it wins).
      { label: 'Pickup date', value: `${(str(args.reportingAt) ? reportingAt : pickupAt).replace('T', ' ')}${timeDefault && !str(args.reportingAt) ? ' (default time)' : ''}` },
      { label: 'Expected delivery', value: `${deliveryText(preview.expectedDeliveryAt).replace('T', ' ')}${preview.deliverySuggested ? ' (suggested)' : ''}` },
      { label: 'Weight', value: weightLine(weight, unit) },
      ...(said('truckType') ? [{ label: 'Truck', value: body.truckType }] : []),
      ...(fitWarning ? [{ label: 'Check truck', value: `${fitWarning} You can still confirm, or ${quick ? 'choose another' : 'ask to change the'} truck.` }] : []),
      ...(quick && cargoCheck ? [{ label: 'Check cargo', value: cargoCheck }] : []),
      ...(body.bodyType && said('bodyType') ? [{ label: 'Body type', value: body.bodyType }] : []),
      ...(said('packageQty') || said('packageUnit')
        ? [{ label: 'Packages', value: `${Number(packageQty)} ${packageUnit}` }]
        : []),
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
    let offerSnapshot: string;
    // The carriers the booking would go to, each with a one-line review from this shipper's own history; the user can untick any.
    let options: { id: string; name: string; detail: string; left?: string }[];
    if ('offeredTo' in preview) {
      lines.push({
        label: 'Carrier search',
        value: `Contract: offered to ${preview.offeredTo[0]?.name ?? 'one carrier'} only, at its contract rate; it has ${windowLabel(preview.respondHours)} to accept.${modeNote ? ` ${modeNote}` : ''}`,
      });
      // The one offered first, then the other free contract carriers to pick instead (one only).
      const offered = new Set(preview.offeredTo.map((c) => c.id));
      options = [...preview.offeredTo, ...shown.contract.carriers.filter((c) => !offered.has(c.id))].map((c) => ({
        id: c.id,
        name: c.name,
        detail: `${inr(c.rate)} · contract rate${c.transitDays ? ` · ${c.transitDays} day transit` : ''}`,
        // Room left this month (or on the route when tighter): the shipper's own limits, shown on the card only.
        ...(list.find((x) => x.id === c.id)?.capacity ? { left: capacityLeftText(list.find((x) => x.id === c.id)!.capacity!) } : {}),
      }));
      offerSnapshot = `contract:${preview.offeredTo.map((c) => `${c.id}@${c.rate}`).sort().join(',')}`;
    } else {
      const respond = 'respondHours' in preview ? preview.respondHours : (hours ?? 0);
      lines.push({
        label: 'Carrier search',
        value: `Broadcast: carriers quote within ${windowLabel(respond)}, you choose.${modeNote ? ` ${modeNote}` : ''}`,
      });
      const eligible = await broadcastFree(ctx.companyId, pickup!.city, drop!.city, truckType, pickupDate, weightKg / 1000, preview.expectedDeliveryAt);
      options = eligible.carriers.map((c) => ({ id: c.carrierId, name: c.carrierName, detail: 'will be asked for a quote' }));
      offerSnapshot = `broadcast:${eligible.carriers.map((c) => c.carrierId).sort().join(',')}`;
    }
    const reviews = await carrierNotes(ctx.companyId, options.map((o) => o.id));
    const contract = 'offeredTo' in preview;
    const chosenId = 'offeredTo' in preview ? preview.offeredTo[0]?.id : undefined;
    const select: ActionSelect = {
      key: 'carriers',
      label: contract ? 'Carrier to offer to' : 'Carriers to ask',
      min: 1,
      ...(contract ? { single: true } : {}),
      options: options.map((o) => ({ ...o, ...(reviews.get(o.id) ?? {}), selected: !contract || o.id === chosenId })),
      // A contract card counts the contract carriers (not every carrier a broadcast could ask), so the sentence matches the list.
      free: {
        truck: said('truckType') ? truckType : null,
        leftOut: contract ? shown.contract.unfree.length : shown.leftOut,
        ...(contract ? { leftOutNames: shown.contract.unfreeNames, fullNames: shown.contract.full.map((c) => c.name) } : {}),
      },
    };
    // One-tap switch to the other way of finding carriers, offered only when it has carriers (the server re-prepares the card).
    let alt: ActionSwitch | undefined;
    if (mode === 'CONTRACT') {
      const b = await broadcastFree(ctx.companyId, pickup!.city, drop!.city, truckType, pickupDate, weightKg / 1000, preview.expectedDeliveryAt);
      if (b.carriers.length) alt = { mode: 'BROADCAST', label: 'Make it broadcast' };
    } else if (modes.includes('CONTRACT') && lane.contract.carriers.length) alt = { mode: 'CONTRACT', label: 'Use contract rates' };
    // What re-preparing needs: the same arguments, with the pickup time already resolved to an exact time.
    const keep = { ...args, pickupAt, ...(quick ? { quick: true } : {}) };
    // What the card shows is what gets booked.
    const payload = { ...body, expectedDeliveryAt: deliveryText(preview.expectedDeliveryAt) };
    return { payload, lines, offerSnapshot, select, args: keep, ...(alt ? { switch: alt } : {}) };
  },

  /** The date, contracts or addresses may have changed since the card was shown: the carriers and rates must be the same. */
  async stale(ctx, payload, offerSnapshot) {
    const b = await readBooking(payload, ctx.companyId, { reportingRequired: true, sourcing: true });
    return driftedFrom(b, offerSnapshot);
  },

  /** `selected` = the carrier ids the user left ticked on the card (undefined = all, as before). Only they get the offer or invite. */
  async confirm(tx, ctx, payload, selected) {
    let body = payload;
    // Contract: the offer goes to the one carrier picked on the card (readBooking re-checks its rate and free truck).
    if (selected && Array.isArray(payload.carrierIds)) {
      if (selected.length !== 1) throw new HttpError(400, 'INVALID_SELECTION', 'Choose one carrier.');
      body = { ...payload, carrierIds: selected };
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
      result: { message: `Booked ${trip.number}${booking.leftOutUsual ? `. ${booking.leftOutUsual} usual ${booking.leftOutUsual === 1 ? 'carrier was' : 'carriers were'} left out: no free truck or driver that day.` : ''}`, href: `/shipments/${trip.id}`, tripId: trip.id, tripNumber: trip.number },
      // Audits and the first carrier's notification: the trip exists and is never undone. The audit records who was asked and who was unticked.
      afterCommit: (meta) =>
        recordNewTrip(trip, booking, ctx.user.id, 'assistant', {
          ...meta,
          carriersSelected: label(sent),
          carriersUnticked: label(left),
        }),
    };  },
};
