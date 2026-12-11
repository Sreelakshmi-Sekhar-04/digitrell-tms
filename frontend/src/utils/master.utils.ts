import { toRupeeInput } from '@/components/ui/Choice';
import { prettyPhone } from '@/utils/format.utils';
import { ROLE_OPTIONS } from '@/constants/master.constants';
import type {
  Address,
  AddressForm,
  Carrier,
  CarrierForm,
  Lane,
  LaneForm,
  RateCard,
  RateCardForm,
  RateLineForm,
  TeamUser,
  UserForm,
} from '@/types/master.types';

let nextKey = 1;
export const blankRateLine = (seed: Partial<RateLineForm> = {}): RateLineForm => ({
  key: nextKey++,
  origin: '',
  destination: '',
  truckType: '',
  rate: '',
  detentionPerDay: '',
  freeHours: '',
  transitDays: '',
  ...seed,
});

export const rateCardToForm = (c: RateCard): RateCardForm => ({
  carrierId: c.carrier.id,
  validFrom: c.validFrom ?? '',
  validTo: c.validTo ?? '',
  notes: c.notes ?? '',
  lines: c.lines.map((l) =>
    blankRateLine({
      origin: l.origin,
      destination: l.destination,
      truckType: l.truckType,
      rate: l.rate != null ? toRupeeInput(String(l.rate)) : '',
      detentionPerDay: l.detentionPerDay != null ? toRupeeInput(String(l.detentionPerDay)) : '',
      freeHours: l.freeHours != null ? String(l.freeHours) : '',
      transitDays: l.transitDays != null ? String(l.transitDays) : '',
    }),
  ),
});

/** Comparable form state for the unsaved-changes check (ignores the React keys). */
export const rateCardSnapshot = (f: RateCardForm) =>
  JSON.stringify({ ...f, lines: f.lines.map(({ key: _key, ...l }) => l) });

export const userToForm = (u: TeamUser): UserForm => ({
  name: u.name,
  phone: u.phone ? prettyPhone(u.phone) : '',
  email: u.email ?? '',
  role: u.role,
  approvalLimit: u.approvalLimit ? toRupeeInput(String(u.approvalLimit)) : '',
  language: u.language,
});

export const roleLabel = (r: string) => ROLE_OPTIONS.find((o) => o.value === r)?.label ?? r;

export const addressToForm = (a: Address): AddressForm => ({
  name: a.name,
  city: a.city,
  line1: a.line1,
  kind: a.kind,
  contactName: a.contactName ?? '',
  contactPhone: a.contactPhone ? prettyPhone(a.contactPhone) : '',
  hours: a.hours ?? '',
});

export const carrierToForm = (c: Carrier): CarrierForm => ({
  name: c.name,
  phone: c.phone ? prettyPhone(c.phone) : '',
  contactName: c.contactName ?? '',
  contactPhone: c.contactPhone ? prettyPhone(c.contactPhone) : '',
  email: c.email ?? '',
  city: c.city ?? '',
  address: c.address ?? '',
  gstin: c.gstin ?? '',
  pan: c.pan ?? '',
  notes: c.notes ?? '',
  isActive: c.isActive,
  freightPoNumber: c.freightPoNumber ?? '',
  priority: c.priority ?? 'NORMAL',
  internalNote: c.internalNote ?? '',
});

export const laneToForm = (l: Lane): LaneForm => ({
  origin: l.origin,
  destination: l.destination,
  truckType: l.truckType,
  awardRule: l.awardRule,
  carrierIds: l.carriers.map((c) => c.id),
  isActive: l.isActive,
});

/** A consignee row as the form's strings (nulls become empty). */
export const consigneeToForm = (c: import('@/types/master.types').Consignee): import('@/types/master.types').ConsigneeForm => ({
  name: c.name,
  legalName: c.legalName ?? '',
  tradeName: c.tradeName ?? '',
  businessType: c.businessType ?? '',
  gstRegType: c.gstRegType ?? 'REGULAR',
  gstin: c.gstin ?? '',
  pan: c.pan ?? '',
  cin: c.cin ?? '',
  otherRegistration: c.otherRegistration ?? '',
  designation: c.designation ?? '',
  area: c.area ?? '',
  district: c.district ?? '',
  paymentTerms: c.paymentTerms ?? '',
  deliveryWindow: c.deliveryWindow ?? '',
  remarks: c.remarks ?? '',
  contactName: c.contactName ?? '',
  email: c.email ?? '',
  phone: c.phone ?? '',
  altPhone: c.altPhone ?? '',
  line1: c.line1 ?? '',
  line2: c.line2 ?? '',
  city: c.city ?? '',
  state: c.state ?? '',
  country: c.country ?? 'India',
  postalCode: c.postalCode ?? '',
  deliveryNotes: c.deliveryNotes ?? '',
  defaultAddressId: c.defaultAddress?.id ?? '',
});
