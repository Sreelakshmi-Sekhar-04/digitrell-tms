import { badRequest } from '../../errors/http-error';
import { EMAIL_RE } from '../auth/auth.constants';
import { ANY_TRUCK } from '../masters/vehicle-type.service';
import { PLATFORM_ROLES, type PlatformRole } from './platform.constants';
import type { BodyInput, TruckInput } from './platform.masters.service';

const fail = (fields: Record<string, string>) => badRequest('Please fix the highlighted fields.', fields);
const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const intOrNull = (v: unknown, field: string, fields: Record<string, string>): number | null | undefined => {
  if (v === undefined) return undefined;
  if (v === null || v === '') return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n <= 0 || n > 200_000) fields[field] = 'Use a whole number of kg, up to 200000.';
  return n;
};

export function parseTruck(b: Record<string, unknown>, create: boolean): TruckInput {
  const f: Record<string, string> = {};
  const out: TruckInput = {};
  if (create || b.name !== undefined) {
    out.name = text(b.name);
    if (out.name.length < 2 || out.name.length > 40) f.name = 'Name is 2 to 40 characters. It cannot be changed later.';
    else if (out.name.toUpperCase() === ANY_TRUCK) f.name = 'ANY means "every truck type" on a lane, so it cannot be a truck type.';
  }
  if (create || b.label !== undefined) {
    out.label = text(b.label);
    if (out.label.length < 2 || out.label.length > 60) f.label = 'Label is 2 to 60 characters.';
  }
  out.capacityMinKg = intOrNull(b.capacityMinKg, 'capacityMinKg', f);
  out.capacityMaxKg = intOrNull(b.capacityMaxKg, 'capacityMaxKg', f);
  if (out.capacityMinKg && out.capacityMaxKg && out.capacityMinKg > out.capacityMaxKg) f.capacityMinKg = 'Minimum cannot be above maximum.';
  if (b.capacityNote !== undefined) out.capacityNote = text(b.capacityNote).slice(0, 80) || null;
  if (b.sortOrder !== undefined) {
    out.sortOrder = Number(b.sortOrder);
    if (!Number.isInteger(out.sortOrder) || out.sortOrder < 0 || out.sortOrder > 10_000) f.sortOrder = 'Use a whole number from 0 to 10000.';
  }
  if (b.isActive !== undefined) out.isActive = b.isActive === true;
  if (Object.keys(f).length) throw fail(f);
  if (!create) delete out.name; // a truck type's name is what other records store
  return out;
}

export function parseBody(b: Record<string, unknown>, create: boolean): BodyInput {
  const f: Record<string, string> = {};
  const out: BodyInput = {};
  if (create || b.name !== undefined) {
    out.name = text(b.name);
    if (out.name.length < 2 || out.name.length > 40) f.name = 'Name is 2 to 40 characters.';
  }
  if (b.sortOrder !== undefined) {
    out.sortOrder = Number(b.sortOrder);
    if (!Number.isInteger(out.sortOrder) || out.sortOrder < 0 || out.sortOrder > 10_000) f.sortOrder = 'Use a whole number from 0 to 10000.';
  }
  if (b.isActive !== undefined) out.isActive = b.isActive === true;
  if (Object.keys(f).length) throw fail(f);
  return out;
}

/** The invite token travels in the body, never in the URL (paths are logged). */
export const parseInviteJoin = (b: Record<string, unknown>) => ({ token: text(b.token), password: String(b.password ?? '') });

export function parseNewStaff(b: Record<string, unknown>) {
  const email = text(b.email).toLowerCase();
  const name = text(b.name);
  const f: Record<string, string> = {};
  if (!EMAIL_RE.test(email)) f.email = 'Enter a valid email.';
  if (name.length < 2 || name.length > 80) f.name = 'Enter their name.';
  if (!PLATFORM_ROLES.includes(b.role as PlatformRole)) f.role = 'Choose Platform admin or Support.';
  if (Object.keys(f).length) throw fail(f);
  return { email, name, role: b.role as PlatformRole };
}

export function parseRole(b: Record<string, unknown>): PlatformRole {
  if (!PLATFORM_ROLES.includes(b.role as PlatformRole)) throw fail({ role: 'Choose Platform admin or Support.' });
  return b.role as PlatformRole;
}
