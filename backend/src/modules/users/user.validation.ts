import { Prisma } from '@prisma/client';
import { badRequest } from '../../errors/http-error';
import { Validator } from '../../validation/validator';
import { LANGUAGES, ROLES_WITH_LIMIT, SHIPPER_ROLES, type ShipperRole } from '../../constants/master.constants';
import { toNumber } from '../../utils/number.utils';

/**
 * Role and approval limit go together: approver roles need a limit, booking executives have none,
 * and nobody can grant a limit above the inviting user's own.
 */
function checkRoleAndLimit(v: Validator, role: ShipperRole | null, limit: number | null, actorLimit: number | null) {
  if (!role) return;
  if (ROLES_WITH_LIMIT.includes(role) && limit == null)
    v.fail('approvalLimit', 'Set how much this person can approve in one decision.');
  if (role === 'BOOKING_EXECUTIVE' && limit != null)
    v.fail('approvalLimit', 'Booking executives cannot approve, so they have no limit.');
  if (limit != null && actorLimit != null && limit > actorLimit) {
    v.fail('approvalLimit', `You can grant up to your own limit, ₹${actorLimit.toLocaleString('en-IN')}.`);
  }
}

export interface NewUserInput {
  name: string;
  phone: string | null;
  email: string | null;
  role: ShipperRole;
  approvalLimit: number | null;
  language: string;
}

/** Invite form. `actorLimit` is the inviting user's own approval limit (nobody can grant more). */
export function parseNewUser(body: Record<string, unknown>, actorLimit: number | null): NewUserInput {
  const v = new Validator(body);
  const name = v.text('name', 'their name', { required: true, max: 80 });
  const phone = v.phone('phone', 'their mobile', { required: true });
  // Email is how people sign in and get updates, so it is required.
  const email = v.email('email', 'their email', { required: true });
  const role = v.oneOf('role', 'a role', SHIPPER_ROLES);
  const approvalLimit = v.money('approvalLimit', 'the approval limit');
  const language = v.oneOf('language', 'a language', LANGUAGES, { required: false }) ?? 'en';
  checkRoleAndLimit(v, role, approvalLimit, actorLimit);
  v.done();
  return { name: name!, phone, email, role: role!, approvalLimit, language };
}

/**
 * Edit form: only the fields present are changed. `target` is the user being edited; `actorLimit`
 * is the editor's own limit (null when editing yourself). `self` guards against locking the company out.
 */
export function parseUserUpdate(
  body: Record<string, unknown>,
  target: { role: string; approvalLimit: { toString(): string } | null },
  actorLimit: number | null,
  self: boolean,
): Prisma.UserUpdateInput {
  const v = new Validator(body);
  const data: Prisma.UserUpdateInput = {};
  if (v.has('name')) data.name = v.text('name', 'their name', { required: true, max: 80 })!;
  if (v.has('phone')) data.phone = v.phone('phone', 'their mobile', { required: true });
  if (v.has('email')) data.email = v.email('email', 'their email', { required: true });
  if (v.has('language')) data.language = v.oneOf('language', 'a language', LANGUAGES)!;
  const role = v.has('role') ? v.oneOf('role', 'a role', SHIPPER_ROLES) : (target.role as ShipperRole);
  const limit = v.has('approvalLimit')
    ? v.money('approvalLimit', 'the approval limit')
    : toNumber(target.approvalLimit);
  if (v.has('role') || v.has('approvalLimit')) {
    // Your own limit can stay as it is; only changes are capped at your own limit.
    checkRoleAndLimit(v, role, limit, self ? null : actorLimit);
    data.role = role!;
    data.approvalLimit = limit != null ? new Prisma.Decimal(limit) : null;
  }
  if (v.has('isActive')) data.isActive = Boolean(body.isActive);
  // Guard against locking the company out of its own settings.
  if (self && (data.isActive === false || (data.role && data.role !== 'LOGISTICS_HEAD'))) {
    throw badRequest(
      "You can't deactivate yourself or remove your own logistics head role. Ask another logistics head.",
    );
  }
  v.done();
  return data;
}
