import type { SessionUser } from '@/types/auth.types';
import { CARRIER_ROLE_OPTIONS, CLASS_RANK, LIGHT_BODIES } from '@/constants/carrier.constants';
import type {
  CarrierPolicy,
  CarrierProfile,
  CarrierUser,
  CarrierUserForm,
  DocState,
  Driver,
  DriverForm,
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
  countryCode: x.countryCode || '+91',
  phone: prettyPhone(x.phone),
  altPhone: x.altPhone ? prettyPhone(x.altPhone) : '',
  address: x.address ?? '',
  associationType: x.associationType ?? '',
  licenceIssuingState: x.licenceIssuingState ?? '',
  licenceIssueDate: x.licenceIssueDate ?? '',
  usualTruckId: x.usualTruck?.id ?? '',
  email: x.email ?? '',
  licenceNumber: x.licenceNumber ?? '',
  licenceClass: x.licenceClass ?? '',
  licenceExpiry: x.licenceExpiry ?? '',
  language: x.language,
  upiId: x.upi.id ?? '',
});

export const profileToForm = (p: CarrierProfile): ProfileForm => ({
  address: p.address ?? '',
  gstin: p.gstin ?? '',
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
