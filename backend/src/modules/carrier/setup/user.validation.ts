import type { Prisma, User } from '@prisma/client';
import { CARRIER_ROLES } from '../../../constants/carrier.constants';
import { LANGUAGES } from '../../../constants/master.constants';
import { rolesOf } from '../../../utils/carrier.utils';
import { Validator } from '../../../validation/validator';

function readRoles(v: Validator, raw: unknown): string[] | null {
  const list = Array.isArray(raw) ? raw.map(String) : [];
  const clean = CARRIER_ROLES.filter((r) => list.includes(r));
  if (!clean.length || clean.length !== new Set(list).size) {
    v.fail('roles', 'Choose at least one role: owner, traffic manager or accounts.');
    return null;
  }
  return clean;
}

export function parseNewUser(body: Record<string, unknown>) {
  const v = new Validator(body);
  const name = v.text('name', 'their name', { required: true, max: 80 });
  const phone = v.phone('phone', 'their mobile', { required: true });
  const email = v.email('email', 'their email');
  const roles = readRoles(v, body.roles);
  const language = v.oneOf('language', 'a language', LANGUAGES, { required: false }) ?? 'en';
  v.done();
  return { name: name!, phone, email, roles: roles!, language };
}

/** The fields to change, and the roles the user will hold afterwards (unchanged when `roles` is not sent). */
export function parseUserUpdate(body: Record<string, unknown>, target: User) {
  const v = new Validator(body);
  const data: Prisma.UserUpdateInput = {};
  if (v.has('name')) data.name = v.text('name', 'their name', { required: true, max: 80 })!;
  if (v.has('phone')) data.phone = v.phone('phone', 'their mobile', { required: true });
  if (v.has('email')) data.email = v.email('email', 'their email');
  if (v.has('language')) data.language = v.oneOf('language', 'a language', LANGUAGES)!;
  let roles = rolesOf(target);
  if (v.has('roles')) {
    const r = readRoles(v, body.roles);
    if (r) {
      roles = r;
      data.role = r[0];
      data.roles = r.slice(1);
    }
  }
  if (v.has('isActive')) data.isActive = Boolean(body.isActive);
  v.done();
  return { data, roles };
}
