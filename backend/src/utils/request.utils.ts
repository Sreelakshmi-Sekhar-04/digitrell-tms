import type { Request } from 'express';
import type { Actor, AuthUser } from '../types/auth.types';

/** The signed-in user (routes run behind requireAuth, so it is always set). */
export const userOf = (req: Request): AuthUser => req.user!;

/** The signed-in user's company id: every query is scoped to it. */
export const companyOf = (req: Request) => req.user!.companyId;

/** The signed-in user as the actor recorded on audit rows and notifications. */
export const actorOf = (req: Request): Actor => ({ id: req.user!.id, name: req.user!.name, roles: req.user!.roles });

/** The JSON body as a plain record (empty when missing). */
export const bodyOf = (req: Request) => (req.body ?? {}) as Record<string, unknown>;
