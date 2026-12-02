import type { Request } from 'express';
import { userOf } from '../../utils/request.utils';
import type { ShipperActor } from './trip.types';

/** The signed-in user as the actor trip, billing and exception services expect (with their role). */
export const roleActorOf = (req: Request): ShipperActor => {
  const u = userOf(req);
  return { id: u.id, name: u.name, role: u.role };
};
