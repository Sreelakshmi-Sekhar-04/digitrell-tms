import { asyncHandler } from '../../utils/async-handler';
import { bodyOf } from '../../utils/request.utils';
import { parsePlatformLogin, parseReason, parseSuspend } from './platform.validation';
import { clearPlatformCookie, setPlatformCookie } from './platform.cookie';
import * as auth from './platform.auth.service';
import * as accounts from './platform.accounts.service';
import * as people from './platform.people.service';
import * as support from './platform.support.service';
import * as companies from './platform.companies.service';
import * as masters from './platform.masters.service';
import * as auditLog from './platform.audit.service';
import * as healthSvc from './platform.health.service';
import * as staffSvc from './platform.staff.service';
import { parseBody, parseInviteJoin, parseNewStaff, parseRole, parseTruck } from './platform.stage4.validation';
import { parseCompanyEdit, parseNewCompany, parseSeriesBody } from './platform.companies.validation';

export const login = asyncHandler(async (req, res) => {
  const { email, password } = parsePlatformLogin(bodyOf(req));
  const { token, user } = await auth.platformLogin(email, password);
  setPlatformCookie(res, token);
  res.json({ user });
});

export const me = asyncHandler(async (req, res) => {
  res.json({ user: req.platformUser });
});

export const logout = asyncHandler(async (req, res) => {
  await auth.platformLogout(req.platformUser!.id, req.platformTokenHash);
  clearPlatformCookie(res);
  res.status(204).end();
});

export const suspend = asyncHandler(async (req, res) => {
  const { reason } = parseSuspend(bodyOf(req));
  res.json({ company: await accounts.suspendCompany(req.platformUser!.id, req.params.id, reason) });
});

export const reactivate = asyncHandler(async (req, res) => {
  res.json({ company: await accounts.reactivateCompany(req.platformUser!.id, req.params.id) });
});

// ---------- customer accounts (stage 2) ----------

export const listCompanies = asyncHandler(async (req, res) => {
  const s = (v: unknown) => (typeof v === 'string' ? v : undefined);
  res.json(await companies.listCompanies({ type: s(req.query.type), status: s(req.query.status), q: s(req.query.q) }));
});

export const getCompany = asyncHandler(async (req, res) => {
  res.json(await companies.companyDetail(req.params.id, req.platformUser!.role));
});

export const createCompany = asyncHandler(async (req, res) => {
  res.status(201).json(await companies.createCompany(req.platformUser!.id, parseNewCompany(bodyOf(req))));
});

export const approveCompany = asyncHandler(async (req, res) => {
  res.status(201).json(await companies.approveCompany(req.platformUser!.id, req.params.id, bodyOf(req)));
});

export const updateCompany = asyncHandler(async (req, res) => {
  res.json(await companies.updateCompany(req.platformUser!.id, req.params.id, parseCompanyEdit(bodyOf(req))));
});

export const resendInvite = asyncHandler(async (req, res) => {
  const userId = typeof bodyOf(req).userId === 'string' ? (bodyOf(req).userId as string) : undefined;
  res.json(await companies.resendInvite(req.platformUser!.id, req.params.id, userId));
});

export const setLrSeries = asyncHandler(async (req, res) => {
  res.json(await companies.setLrSeries(req.platformUser!.id, req.params.id, parseSeriesBody(bodyOf(req))));
});

export const setInvoiceSeries = asyncHandler(async (req, res) => {
  res.json(await companies.setInvoiceSeries(req.platformUser!.id, req.params.id, parseSeriesBody(bodyOf(req))));
});

// ---------- people and read-only support views (stage 3) ----------

const str = (v: unknown) => (typeof v === 'string' ? v : undefined);
const staff = (req: { platformUser?: { id: string } }) => req.platformUser!.id;

export const searchPeople = asyncHandler(async (req, res) => {
  res.json(await people.searchPeople(staff(req), str(req.query.q) ?? ''));
});
export const resendPersonInvite = asyncHandler(async (req, res) => {
  res.json(await people.resendPersonInvite(staff(req), req.params.id, parseReason(bodyOf(req))));
});
export const sendPersonResetLink = asyncHandler(async (req, res) => {
  res.json(await people.sendPersonResetLink(staff(req), req.params.id, parseReason(bodyOf(req))));
});
export const unlockPerson = asyncHandler(async (req, res) => {
  res.json(await people.unlockPerson(staff(req), req.params.id, parseReason(bodyOf(req))));
});
export const deactivatePerson = asyncHandler(async (req, res) => {
  res.json(await people.setPersonActive(staff(req), req.params.id, false, parseReason(bodyOf(req))));
});
export const reactivatePerson = asyncHandler(async (req, res) => {
  res.json(await people.setPersonActive(staff(req), req.params.id, true, parseReason(bodyOf(req))));
});

// Support views are GETs: the reason travels in the query string and is audited on every read.
export const supportShipments = asyncHandler(async (req, res) => {
  res.json(await support.supportShipments(staff(req), req.params.id, parseReason(req.query, 'why you are opening this view'), { q: str(req.query.q), page: Number(req.query.page) || 1 }));
});
export const supportShipment = asyncHandler(async (req, res) => {
  res.json(await support.supportShipment(staff(req), req.params.id, req.params.tripId, parseReason(req.query, 'why you are opening this view')));
});
export const supportAudit = asyncHandler(async (req, res) => {
  res.json(await support.supportAudit(staff(req), req.params.id, parseReason(req.query, 'why you are opening this view'), req.query));
});
export const supportChats = asyncHandler(async (req, res) => {
  res.json(await support.supportChats(staff(req), req.params.id, parseReason(req.query, 'why you are opening this view')));
});
export const supportChat = asyncHandler(async (req, res) => {
  res.json(await support.supportChat(staff(req), req.params.id, req.params.conversationId, parseReason(req.query, 'why you are opening this view')));
});

// ---------- masters, audit, health, staff (stage 4) ----------

const rsn = (req: { body?: unknown }) => parseReason(bodyOf(req as never));
export const listMasters = asyncHandler(async (_req, res) => {
  res.json(await masters.listMasters());
});
export const createTruckType = asyncHandler(async (req, res) => {
  res.status(201).json(await masters.createTruckType(staff(req), parseTruck(bodyOf(req), true), rsn(req)));
});
export const updateTruckType = asyncHandler(async (req, res) => {
  res.json(await masters.updateTruckType(staff(req), req.params.id, parseTruck(bodyOf(req), false), rsn(req)));
});
export const deleteTruckType = asyncHandler(async (req, res) => {
  res.json(await masters.deleteTruckType(staff(req), req.params.id, rsn(req)));
});
export const createBodyType = asyncHandler(async (req, res) => {
  res.status(201).json(await masters.createBodyType(staff(req), parseBody(bodyOf(req), true), rsn(req)));
});
export const updateBodyType = asyncHandler(async (req, res) => {
  res.json(await masters.updateBodyType(staff(req), req.params.id, parseBody(bodyOf(req), false), rsn(req)));
});
export const deleteBodyType = asyncHandler(async (req, res) => {
  res.json(await masters.deleteBodyType(staff(req), req.params.id, rsn(req)));
});

export const platformAuditList = asyncHandler(async (req, res) => {
  res.json(await auditLog.listPlatformAudit({ staff: str(req.query.staff), company: str(req.query.company), action: str(req.query.action), from: str(req.query.from), to: str(req.query.to), page: Number(req.query.page) || 1 }));
});
export const health = asyncHandler(async (_req, res) => {
  res.json(await healthSvc.platformHealth());
});

export const listStaff = asyncHandler(async (_req, res) => {
  res.json(await staffSvc.listStaff());
});
export const inviteStaff = asyncHandler(async (req, res) => {
  res.status(201).json(await staffSvc.inviteStaff(staff(req), parseNewStaff(bodyOf(req)), rsn(req)));
});
export const resendStaffInvite = asyncHandler(async (req, res) => {
  res.json(await staffSvc.resendStaffInvite(staff(req), req.params.id, rsn(req)));
});
export const setStaffRole = asyncHandler(async (req, res) => {
  res.json(await staffSvc.setStaffRole(staff(req), req.params.id, parseRole(bodyOf(req)), rsn(req)));
});
export const deactivateStaff = asyncHandler(async (req, res) => {
  res.json(await staffSvc.setStaffActive(staff(req), req.params.id, false, rsn(req)));
});
export const reactivateStaff = asyncHandler(async (req, res) => {
  res.json(await staffSvc.setStaffActive(staff(req), req.params.id, true, rsn(req)));
});
export const unlockStaff = asyncHandler(async (req, res) => {
  res.json(await staffSvc.unlockStaff(staff(req), req.params.id, rsn(req)));
});
export const joinWithInviteLink = asyncHandler(async (req, res) => {
  const { token, password } = parseInviteJoin(bodyOf(req));
  res.json(await staffSvc.joinWithStaffInvite(token, password));
});
