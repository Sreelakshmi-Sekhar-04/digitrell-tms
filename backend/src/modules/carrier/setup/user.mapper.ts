import type { User } from '@prisma/client';
import { rolesOf } from '../../../utils/carrier.utils';

export const userView = (u: User) => ({
  id: u.id,
  name: u.name,
  email: u.email,
  phone: u.phone,
  roles: rolesOf(u),
  language: u.language,
  isActive: u.isActive,
  status: !u.isActive ? 'INACTIVE' : u.passwordHash ? 'ACTIVE' : 'INVITED',
});
