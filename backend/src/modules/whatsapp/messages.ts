/** All WhatsApp copy: plain English, at most 300 characters, no money (no budget, rate or freight). */

export const MAX_TEXT = 300;
export const cut = (s: string) => (s.length <= MAX_TEXT ? s : `${s.slice(0, MAX_TEXT - 1)}…`);

/** The five named parameters of the approved assignment template, in order. */
export function assignedParams(p: { tripNumber: string; route: string; reportingTime: string; truckNumber: string; pickupAddress: string }) {
  const v = (s: string) => (s.trim() ? s : '-'); // Wati rejects an empty parameter
  return [
    { name: 'trip_number', value: v(p.tripNumber) },
    { name: 'route', value: v(p.route) },
    { name: 'reporting_time', value: v(p.reportingTime) },
    { name: 'truck_number', value: v(p.truckNumber) },
    { name: 'pickup_address', value: v(p.pickupAddress) },
  ];
}

/** Reply button labels (1 to 20 characters each). Inbound taps are matched against the same words. */
export const BTN = {
  accept: 'Accept',
  reject: 'Reject',
  reachedPickup: 'Reached pickup',
  loaded: 'Loaded',
  reachedDrop: 'Reached drop',
  delay: 'Delay',
  breakdown: 'Breakdown',
  help: 'Help',
  pod: 'POD',
  receipt: 'Receipt',
  other: 'Other',
} as const;

/** What a photo can be: the buttons offered with it (1 to 3, 1 to 20 characters each). */
export const PHOTO_KIND_BUTTONS = [BTN.pod, BTN.receipt, BTN.other] as const;

/** The expense types offered for a receipt: list row titles (1 to 24 characters) and the type each stands for. */
export const EXPENSE_ROWS = [
  { title: 'Diesel', type: 'DIESEL' },
  { title: 'Toll', type: 'TOLL' },
  { title: 'Food', type: 'FOOD' },
  { title: 'Other', type: 'OTHER' },
] as const;

/** The button label for each trip action (typed words are confirmed with it). */
export const ACTION_LABEL = {
  ACCEPT: BTN.accept,
  REJECT: BTN.reject,
  REACHED_PICKUP: BTN.reachedPickup,
  LOADED: BTN.loaded,
  REACHED_DROP: BTN.reachedDrop,
  DELAY: BTN.delay,
  BREAKDOWN: BTN.breakdown,
} as const;

/** The buttons offered after each step. Delay and Breakdown only once the truck is on the road. */
export const NEXT_BUTTONS = {
  ACCEPT: [BTN.reachedPickup, BTN.help],
  REACHED_PICKUP: [BTN.loaded, BTN.help],
  LOADED: [BTN.reachedDrop, BTN.delay, BTN.breakdown],
} as const;

const HELP =
  'Reply Accept, Reject, Reached pickup, Loaded, Reached drop, Delay or Breakdown. Send Trips to see your open trips. With more than one trip, add its number, e.g. Loaded SH-1001.';

export const MSG = {
  off: (tripNumber: string) => cut(`You're off ${tripNumber}.`),
  cancelled: (tripNumber: string) => cut(`${tripNumber} was cancelled.`),
  rescheduled: (tripNumber: string, when: string) => cut(`${tripNumber} rescheduled: ${when}.`),

  unknownNumber: "This number isn't registered with a carrier on DigitRell.",
  help: cut(HELP),
  notUnderstood: cut(`Sorry, I didn't get that. ${HELP}`),
  noTrips: 'You have no open trips right now.',
  whichTrip: 'Which trip? Choose one.',
  chooseTrip: 'Choose trip',
  tripsBody: 'Your open trips.',
  notOnTrip: (tripNumber: string) => cut(`You're no longer on ${tripNumber}.`),
  error: 'Something went wrong. Your carrier has not been updated. Try again or call them.',
  acknowledged: (n: string) => cut(`${n} accepted. Your carrier knows you have seen it.`),
  declined: (n: string) => cut(`${n}: your carrier has been told you can't take this trip. They will call you.`),
  reachedPickup: (n: string) => cut(`${n}: reached pickup recorded.`),
  loaded: (n: string) => cut(`${n}: loaded, on the road. Drive safe.`),
  reachedDrop: (n: string) => cut(`${n}: reached drop recorded.`),
  atDrop: 'Get the consignee to confirm receipt with the code sent to them. Your carrier will mark it delivered.',
  podPrompt: 'Once your carrier marks it delivered, send a photo of the signed LR here.',
  nextStep: (n: string) => cut(`${n}: tap the next step.`),
  picked: (n: string) => cut(`${n} chosen.`),
  confirm: (label: string) => cut(`Did you mean: ${label}?`),
  askProblem: 'What happened? Reply in one message.',
  /** The service's own answer when a problem is reported before the truck is on the road. */
  notOnRoad: 'Problems can be reported for a shipment on the road.',
  problemReported: (n: string, kind: 'DELAY' | 'BREAKDOWN') => cut(`${n}: ${kind === 'DELAY' ? 'delay' : 'breakdown'} reported. Your carrier has been told.`),
  whichTripForFile: 'Which trip is this for? Send its number, like SH-1001, then send the file again.',
  latestPhoto: 'Using your latest photo.',
  mediaFetchFailed: "Couldn't get that file. Send it again.",
  mediaTooLarge: 'That file is over 5 MB. Send a smaller photo.',
  mediaBadType: 'Send a photo or a PDF.',
  whatIsThis: (n: string) => cut(`${n}: what is this file?`),
  expenseTypeBody: 'What was the receipt for?',
  expenseTypeButton: 'Choose type',
  expenseTypeSection: 'Receipt for',
  askAmount: 'How much was it? Type the amount in rupees, like 850.',
  badAmount: 'Type the amount in rupees, like 850.',
  podReceived: (n: string) => cut(`${n}: POD received. Your carrier will check it.`),
  expenseAdded: (n: string, amount: number) => cut(`${n}: receipt for ₹${amount} sent to your carrier to approve.`),
  otherKind: 'Send this in the app or to your carrier.',
  /** A service refusal (409) passed on as it is. */
  refused: (message: string) => cut(message),
};

/** Text used when a delay or breakdown prompt went unanswered. */
export const PROBLEM_FALLBACK = 'Reported on WhatsApp';
/** Text used when a photo was sent in place of the description. */
export const PROBLEM_PHOTO_SENT = 'Reported on WhatsApp (photo sent)';
