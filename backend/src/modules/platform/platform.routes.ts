import { Router } from 'express';
import { requirePlatform } from './platform.middleware';
import { PLATFORM_ADMIN } from './platform.constants';
import { ipRateLimit } from './platform.ratelimit';
import * as c from './platform.controller';
import { testConnection as watiTest } from '../whatsapp/wati-admin.controller';

/**
 * DigitRell staff admin API, mounted at /api/platform (docs/admin). Staff sessions only: a tenant token gets 401.
 * Nothing here approves, awards, accepts, pays or decides anything for a customer,
 * except onboarding a carrier (first login).
 */
export const platformRouter = Router();

/** Nothing staff see is cached by the browser or a proxy (support views carry customer data; the reason can be in a query string). */
platformRouter.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

/** 20 sign-in attempts a minute per IP, on top of the per-account lockout. */
platformRouter.post('/auth/login', ipRateLimit(Number(process.env.PLATFORM_LOGIN_RATE_PER_MIN) || 20, 60_000), c.login);
platformRouter.get('/auth/me', requirePlatform(), c.me);
platformRouter.post('/auth/logout', requirePlatform(), c.logout);

// Account status: platform admins only (SUPPORT is read-only).
platformRouter.post('/accounts/:id/suspend', requirePlatform(PLATFORM_ADMIN), c.suspend);
platformRouter.post('/accounts/:id/reactivate', requirePlatform(PLATFORM_ADMIN), c.reactivate);

// Customer accounts: staff of either role can read; only platform admins write.
platformRouter.get('/companies', requirePlatform(), c.listCompanies);
platformRouter.post('/companies', requirePlatform(PLATFORM_ADMIN), c.createCompany);
platformRouter.get('/companies/:id', requirePlatform(), c.getCompany);
// First login for a carrier a shipper added (onboarding, not a customer's decision).
platformRouter.post('/companies/:id/approve', requirePlatform(PLATFORM_ADMIN), c.approveCompany);
platformRouter.patch('/companies/:id', requirePlatform(PLATFORM_ADMIN), c.updateCompany);
platformRouter.post('/companies/:id/resend-invite', requirePlatform(PLATFORM_ADMIN), c.resendInvite);
platformRouter.put('/companies/:id/lr-series', requirePlatform(PLATFORM_ADMIN), c.setLrSeries);
platformRouter.put('/companies/:id/invoice-series', requirePlatform(PLATFORM_ADMIN), c.setInvoiceSeries);
// The same suspend and reactivate, under the company path the console uses.
platformRouter.post('/companies/:id/suspend', requirePlatform(PLATFORM_ADMIN), c.suspend);
platformRouter.post('/companies/:id/reactivate', requirePlatform(PLATFORM_ADMIN), c.reactivate);

// Wati WhatsApp connection check (platform admins only; never shows the key).
platformRouter.get('/integrations/wati/test', requirePlatform(PLATFORM_ADMIN), watiTest);

// People across companies: staff of either role can search; actions are platform admins only, each with a reason.
platformRouter.get('/people', requirePlatform(), c.searchPeople);
platformRouter.post('/people/:id/resend-invite', requirePlatform(PLATFORM_ADMIN), c.resendPersonInvite);
platformRouter.post('/people/:id/reset-link', requirePlatform(PLATFORM_ADMIN), c.sendPersonResetLink);
platformRouter.post('/people/:id/unlock', requirePlatform(PLATFORM_ADMIN), c.unlockPerson);
platformRouter.post('/people/:id/deactivate', requirePlatform(PLATFORM_ADMIN), c.deactivatePerson);
platformRouter.post('/people/:id/reactivate', requirePlatform(PLATFORM_ADMIN), c.reactivatePerson);

// Read-only support views of one company: GET only, a reason on every request, one SUPPORT_VIEW audit row each.
platformRouter.get('/support/:id/shipments', requirePlatform(), c.supportShipments);
platformRouter.get('/support/:id/shipments/:tripId', requirePlatform(), c.supportShipment);
platformRouter.get('/support/:id/audit', requirePlatform(), c.supportAudit);
platformRouter.get('/support/:id/chats', requirePlatform(), c.supportChats);
platformRouter.get('/support/:id/chats/:conversationId', requirePlatform(), c.supportChat);

// Central masters (truck and body types in the database): staff read, platform admins write. Delete only when nothing uses it.
platformRouter.get('/masters', requirePlatform(), c.listMasters);
platformRouter.post('/masters/truck-types', requirePlatform(PLATFORM_ADMIN), c.createTruckType);
platformRouter.patch('/masters/truck-types/:id', requirePlatform(PLATFORM_ADMIN), c.updateTruckType);
platformRouter.delete('/masters/truck-types/:id', requirePlatform(PLATFORM_ADMIN), c.deleteTruckType);
platformRouter.post('/masters/body-types', requirePlatform(PLATFORM_ADMIN), c.createBodyType);
platformRouter.patch('/masters/body-types/:id', requirePlatform(PLATFORM_ADMIN), c.updateBodyType);
platformRouter.delete('/masters/body-types/:id', requirePlatform(PLATFORM_ADMIN), c.deleteBodyType);

// Platform audit and health: read-only, both roles.
platformRouter.get('/audit', requirePlatform(), c.platformAuditList);
platformRouter.get('/health', requirePlatform(), c.health);

// Staff management: platform admins only. A new staff member sets their own password from the one-time link.
platformRouter.get('/staff', requirePlatform(PLATFORM_ADMIN), c.listStaff);
platformRouter.post('/staff', requirePlatform(PLATFORM_ADMIN), c.inviteStaff);
platformRouter.post('/staff/:id/resend-invite', requirePlatform(PLATFORM_ADMIN), c.resendStaffInvite);
platformRouter.post('/staff/:id/role', requirePlatform(PLATFORM_ADMIN), c.setStaffRole);
platformRouter.post('/staff/:id/deactivate', requirePlatform(PLATFORM_ADMIN), c.deactivateStaff);
platformRouter.post('/staff/:id/reactivate', requirePlatform(PLATFORM_ADMIN), c.reactivateStaff);
platformRouter.post('/staff/:id/unlock', requirePlatform(PLATFORM_ADMIN), c.unlockStaff);
platformRouter.post('/auth/invite', ipRateLimit(Number(process.env.PLATFORM_LOGIN_RATE_PER_MIN) || 20, 60_000), c.joinWithInviteLink);
