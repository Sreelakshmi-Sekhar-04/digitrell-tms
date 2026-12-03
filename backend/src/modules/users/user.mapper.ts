import type { User } from '@prisma/client';
import { toNumber } from '../../utils/number.utils';

export const toUserView = (u: User) => ({
  id: u.id,
  name: u.name,
  email: u.email,
  phone: u.phone,
  role: u.role,
  approvalLimit: toNumber(u.approvalLimit),
  language: u.language,
  isActive: u.isActive,
  status: !u.isActive ? 'INACTIVE' : u.passwordHash ? 'ACTIVE' : 'INVITED',
});
