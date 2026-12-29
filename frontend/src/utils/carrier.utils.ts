import type { SessionUser } from '@/types/auth.types';
import { CARRIER_ROLE_OPTIONS, CLASS_RANK, INDIAN_STATE_CODES, LIGHT_BODIES } from '@/constants/carrier.constants';
import type {
  AssignDriver,
  AssignTruck,
  CarrierPolicy,
  CarrierProfile,
  CarrierUser,
  CarrierUserForm,
  DocState,
  Driver,
  DriverForm,
  LoadSummary,
  PolicyForm,
  ProfileForm,
  RateCard,
  RateCardForm,
  Truck,
  TruckForm,
} from '@/types/carrier.types';
import { dateTimeIST, istDayOf, timeIST } from '@/utils/date.utils';
import { prettyPhone, rupees } from '@/utils/format.utils';
import { toRupeeInput } from '@/components/ui/Choice';

/**
 * The truck number's problem, or '' when it looks right. Same rules as the server's checkTruckNumber
 * (utils/carrier.utils.ts), which checks again and also refuses duplicates.
 */
export function truckNumberError(raw: string, today = new Date()): string {
  const s = raw.replace(/[\s-]/g, '').toUpperCase();
  if (!s) return 'Enter the truck number.';
  const bad = Array.from(new Set(s.replace(/[A-Z0-9]/g, '')));
  if (bad.length)
    return `Use only letters and digits (spaces and hyphens are fine), not ${bad.map((c) => `"${c}"`).join(', ')}.`;
  const bh = s.match(/^(\d{2})BH(\d{4})([A-Z]{1,2})$/);
  if (bh) {
    if (Number(bh[1]) < 21 || Number(bh[1]) > today.getFullYear() % 100)
      return `${bh[1]} is not a Bharat series year. BH numbers start with the year of registration, 21 or later.`;
    if (/[IO]/.test(bh[3])) return 'Bharat series letters never use I or O. Check the number on the RC.';
    return Number(bh[2]) ? '' : 'The 4-digit number cannot be 0000.';
  }
  const m = s.match(/^([A-Z]{2})(\d{1,2})([A-Z]{0,3})(\d{4})$/);
  const state = s.slice(0, 2);
  if (/^[A-Z]{2}/.test(s) && !INDIAN_STATE_CODES.includes(state))
    return `${state} is not an Indian state code. Enter the number as on the RC.`;
  if (m) {
    if (!Number(m[2])) return 'The RTO code cannot be 0 or 00.';
    return Number(m[4]) ? '' : 'The 4-digit number cannot be 0000.';
  }
  return 'Enter the number as on the RC, e.g. TN 09 BX 4471 or 22 BH 1234 AA.';
}

export const carrierRoleLabel = (r: string) => CARRIER_ROLE_OPTIONS.find((o) => o.value === r)?.label ?? r;

export function licenceCovers(
  licenceClass: string | null,
  truck: { truckType: string | null; capacityKg: number | null },
): boolean {
  if (!licenceClass) return false;
  const light = !truck.truckType || LIGHT_BODIES.includes(truck.truckType);
  const kg = truck.capacityKg;
  const need = kg != null && kg > 0 ? (kg <= 7500 && light ? 1 : kg <= 12000 ? 2 : 3) : light ? 1 : 3;
  return (CLASS_RANK[licenceClass] ?? 0) >= need;
}

/**
 * The truck and driver to pre-select for a load (both may be undefined when none can take it).
 * Truck: the right type with all documents valid before one with papers expiring, preferring a truck
 * whose usual driver is free and licensed for it. Driver: that usual driver, else the free driver whose
 * licence covers the truck with the lowest class, so heavier licences stay free for bigger trucks.
 */
export function suggestAssignment(trucks: AssignTruck[], drivers: AssignDriver[]) {
  const freeFor = (t: AssignTruck) => drivers.filter((d) => d.status === 'FREE' && licenceCovers(d.licenceClass, t));
  const usualFor = (t: AssignTruck) => freeFor(t).find((d) => d.id === t.usualDriverId);
  const ready = trucks.filter((t) => t.matchesType && (t.status === 'READY' || t.status === 'EXPIRING'));
  const ordered = [...ready.filter((t) => t.status === 'READY'), ...ready.filter((t) => t.status === 'EXPIRING')];
  const truck = ordered.find((t) => usualFor(t)) ?? ordered.find((t) => freeFor(t).length > 0) ?? ordered[0];
  if (!truck) return { truck: undefined, driver: undefined };
  const driver =
    usualFor(truck) ??
    [...freeFor(truck)].sort(
      (a, b) =>
        (CLASS_RANK[a.licenceClass ?? ''] ?? 9) - (CLASS_RANK[b.licenceClass ?? ''] ?? 9) ||
        a.name.localeCompare(b.name),
    )[0];
  return { truck, driver };
}

export function hasRole(user: SessionUser | null, ...roles: string[]) {
  return !!user && (user.roles ?? [user.role]).some((r) => roles.includes(r));
}

/** Greeting for the carrier Home heading, by the browser's local hour. */
export function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

/** Rupees, or lakhs (₹1.2 L) from 1,00,000 up. */
export const lakh = (n: number) =>
  n >= 100000 ? `₹${(n / 100000).toLocaleString('en-IN', { maximumFractionDigits: 1 })} L` : rupees(n);

/** "today at 14:30 (1 h 12 min left)" or "on 28 Nov, 14:30 (1 day 4 h left)". */
export function closesText(deadline: string | null, minutesLeft: number | null) {
  if (!deadline) return 'soon';
  const today = istDayOf(new Date(deadline)) === istDayOf(new Date());
  const when = today ? `today at ${timeIST(deadline)}` : `on ${dateTimeIST(deadline)}`;
  if (minutesLeft == null) return when;
  const d = Math.floor(minutesLeft / 1440);
  const h = Math.floor((minutesLeft % 1440) / 60);
  const m = minutesLeft % 60;
  const left = d ? `${d} day${d > 1 ? 's' : ''} ${h} h` : h ? `${h} h ${m} min` : `${m} min`;
  return `${when} (${left} left)`;
}

/** Same rule as the server (backend utils/carrier.utils.ts docState), for the live preview in the truck drawer. */
export function previewDocState(iso: string): DocState {
  if (!iso) return 'MISSING';
  const today = new Date(new Date().toISOString().slice(0, 10) + 'T00:00:00Z').getTime();
  const t = new Date(`${iso}T00:00:00Z`).getTime();
  if (t < today) return 'EXPIRED';
  if (t < today + 15 * 86400_000) return 'EXPIRING';
  return 'VALID';
}

/** Today (UTC date) as YYYY-MM-DD. */
export const todayIso = () => new Date().toISOString().slice(0, 10);
/** The coming 31 March (financial year end). */
export const yearEnd = () => `${new Date().getFullYear() + (new Date().getMonth() >= 2 ? 1 : 0)}-03-31`;

export const policyToForm = (p: CarrierPolicy): PolicyForm => ({
  bandPct: String(p.bandPct),
  marginFloorPct: String(p.marginFloorPct),
  invoiceApprovalAbove: toRupeeInput(String(p.invoiceApprovalAbove)),
  maxAdvancePct: String(p.maxAdvancePct),
  advanceApprovalAbove: toRupeeInput(String(p.advanceApprovalAbove)),
  backupApproverId: p.backupApproverId ?? '',
  autonomy: { ...p.autonomy },
});

export const userToForm = (u: CarrierUser): CarrierUserForm => ({
  name: u.name,
  phone: u.phone ? prettyPhone(u.phone) : '',
  email: u.email ?? '',
  roles: u.roles,
  language: u.language,
});

export const driverToForm = (x: Driver): DriverForm => ({
  name: x.name,
  phone: prettyPhone(x.phone),
  licenceNumber: x.licenceNumber ?? '',
  licenceClass: x.licenceClass ?? '',
  licenceExpiry: x.licenceExpiry ?? '',
  language: x.language,
  upiId: x.upi.id ?? '',
});

export const profileToForm = (p: CarrierProfile): ProfileForm => ({
  address: p.address ?? '',
  gstin: p.gstin ?? '',
  transporterId: p.transporterId ?? '',
  pan: p.pan ?? '',
  gstOption: p.gstOption ?? '',
  tdsDeclared: p.tdsDeclared,
  bankAccountName: p.bankAccountName ?? '',
  bankAccountNo: p.bankAccountNo ?? '',
  bankIfsc: p.bankIfsc ?? '',
});

export const rateToForm = (r: RateCard): RateCardForm => ({
  shipperId: r.shipper?.id ?? '',
  origin: r.origin,
  destination: r.destination,
  truckType: r.truckType,
  rate: toRupeeInput(String(r.rate)),
  bandPct: String(r.bandPct),
  tripCost: r.tripCost ? toRupeeInput(String(r.tripCost)) : '',
  validFrom: r.validFrom,
  validTo: r.validTo,
});

export const truckToForm = (t: Truck): TruckForm => {
  const doc = (k: string) => t.docs.find((d) => d.key === k)?.expiry ?? '';
  return {
    // The form takes capacity in tonnes; the API stores kg.
    number: t.number,
    truckType: t.truckType,
    ownership: t.ownership,
    make: t.make ?? '',
    capacityKg: t.capacityKg ? String(t.capacityKg / 1000) : '',
    ownerName: t.ownerName ?? '',
    ownerPhone: t.ownerPhone ? prettyPhone(t.ownerPhone) : '',
    usualDriverId: t.usualDriver?.id ?? '',
    rcExpiry: doc('rcExpiry'),
    insuranceExpiry: doc('insuranceExpiry'),
    permitExpiry: doc('permitExpiry'),
    fitnessExpiry: doc('fitnessExpiry'),
    pucExpiry: doc('pucExpiry'),
  };
};

/** The shipments list the carrier last looked at (tab and search), so a record's breadcrumb goes back to it. */
export const LOADS_URL_KEY = 'carrier.loads.url';
export function lastLoadsUrl(): string {
  if (typeof window === 'undefined') return '/carrier/shipments';
  const url = window.sessionStorage.getItem(LOADS_URL_KEY);
  return url?.startsWith('/carrier/shipments') ? url : '/carrier/shipments';
}

/**
 * The next thing this user can do on a shipment in the list, or null when it waits on someone else or the user's
 * role cannot do it. Same role rules as the panels on the shipment page.
 */
export function loadAction(l: LoadSummary, user: SessionUser | null): string | null {
  const runs = hasRole(user, 'OWNER', 'TRAFFIC_MANAGER');
  const bills = hasRole(user, 'OWNER', 'ACCOUNTS');
  if (l.group === 'closed' || l.group === 'waiting') return null;
  // A claim the shipper raised comes first: the trip cannot be billed until it is answered.
  if ((l.panel === 'delivered' || l.panel === 'unbilled') && /claim/i.test(l.nextStep)) return runs ? 'Answer claim' : null;
  switch (l.panel) {
    case 'offer':
      return runs ? (l.amount == null ? 'Quote' : 'Reply') : null;
    case 'won':
      return runs ? 'Assign truck' : null;
    case 'assigned':
      return runs ? 'Issue LR' : null;
    case 'ready':
    case 'transit':
    case 'hold':
      return runs ? 'Update trip' : null;
    case 'delivered':
      return runs && l.group === 'action' ? 'Upload POD' : null;
    case 'unbilled':
      return bills ? 'Create invoice' : null;
    case 'invoiced':
      return bills && l.group === 'action' ? 'Correct invoice' : null;
    default:
      return null;
  }
}
