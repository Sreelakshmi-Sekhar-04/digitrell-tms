import { randomUUID } from 'crypto';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { HttpError, badRequest } from '../../errors/http-error';
import { storage } from '../../lib/storage';
import { requireCarrier, requireCarrierRole } from '../../middleware/auth.middleware';
import { uploadSingle } from '../../middleware/upload.middleware';
import { asyncHandler } from '../../utils/async-handler';
import { companyOf, userOf } from '../../utils/request.utils';
import type { AttachmentRef } from './assistant.types';

/**
 * Files a user attaches in the chat (for example a POD photo). The bytes go to lib/storage; a small record
 * (owner, name, use-by time) is kept in memory, so an attachment lives for ATTACHMENT_TTL_MS or until an
 * action consumes it, and a server restart drops it (the user attaches again). The model never sees bytes
 * or ids: only the file name, added to the message by withAttachmentNote().
 */

export const ATTACHMENT_MAX_BYTES = 5 * 1024 * 1024;
export const ATTACHMENT_TTL_MS = 60 * 60 * 1000;
const MAX_PER_MESSAGE = 5;
const MAX_PER_USER = 10;
const UPLOADS_PER_MINUTE = 10;
const SWEEP_INTERVAL_MS = 10 * 60 * 1000;
/** Every assistant file's storage key starts with this, so start-up cleanup never touches other uploads. */
const STORAGE_PREFIX = 'assistant-att-';

/** Allowed types: the extension to store, and the bytes every real file of that type starts with. */
const TYPES: Record<string, { ext: string; magic: number[] }> = {
  'image/jpeg': { ext: '.jpg', magic: [0xff, 0xd8, 0xff] },
  'image/png': { ext: '.png', magic: [0x89, 0x50, 0x4e, 0x47] },
  'application/pdf': { ext: '.pdf', magic: [0x25, 0x50, 0x44, 0x46] },
};

interface Stored extends AttachmentRef {
  userId: string;
  companyId: string;
  key: string;
  ext: string;
  expiresAt: number;
  createdAt: number;
}
const STORE = new Map<string, Stored>();

type Owner = { userId: string; companyId: string };
const ownerOf = (req: Request): Owner => ({ userId: userOf(req).id, companyId: companyOf(req) });
const view = ({ id, name, size, mimeType }: Stored): AttachmentRef => ({ id, name, size, mimeType });

/** Drops expired attachments and their files. */
async function sweep() {
  const now = Date.now();
  for (const [id, a] of STORE)
    if (a.expiresAt <= now) {
      STORE.delete(id);
      await storage.delete(a.key);
    }
}

/**
 * Records live in memory, so after a restart every stored assistant file is an orphan: delete them all (only
 * keys with STORAGE_PREFIX, never other uploads). Then sweep expired ones on a timer.
 */
storage.deleteByPrefix(STORAGE_PREFIX).catch(() => undefined);
setInterval(() => void sweep().catch(() => undefined), SWEEP_INTERVAL_MS).unref();

/** Upload rate per user: at most UPLOADS_PER_MINUTE in any minute (in memory, per API instance). */
const uploadTimes = new Map<string, number[]>();
function checkUploadRate(userId: string, now = Date.now()) {
  const recent = (uploadTimes.get(userId) ?? []).filter((t) => now - t < 60_000);
  if (recent.length >= UPLOADS_PER_MINUTE)
    throw new HttpError(
      429,
      'ATTACHMENT_RATE_LIMITED',
      'You are attaching files too fast. Wait a minute and try again.',
    );
  recent.push(now);
  uploadTimes.set(userId, recent);
}

const countOf = (userId: string) => [...STORE.values()].filter((a) => a.userId === userId).length;
const tooMany = () =>
  new HttpError(409, 'TOO_MANY_ATTACHMENTS', 'Too many files waiting. Use or wait for the earlier ones.');

/** Runs before multer buffers anything: rate limit, then the per-user cap. */
const precheck = asyncHandler(async (req: Request, _res: Response, next: NextFunction) => {
  checkUploadRate(userOf(req).id);
  await sweep();
  if (countOf(userOf(req).id) >= MAX_PER_USER) throw tooMany();
  next();
});

/** A name the model can read safely: no control characters or brackets, cut short. */
const safeName = (raw: string) =>
  raw
    .replace(/[\u0000-\u001f\u007f[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60) || 'file';

async function upload(req: Request, res: Response) {
  const file = req.file;
  if (!file) throw badRequest('Attach a JPG, PNG or PDF file in the "file" field.');
  const type = TYPES[file.mimetype];
  const ok = !!type && type.magic.every((b, i) => file.buffer[i] === b);
  if (!type || !ok) throw new HttpError(400, 'FILE_TYPE', 'Attach a JPG, PNG or PDF file.');
  const owner = ownerOf(req);
  if (countOf(owner.userId) >= MAX_PER_USER) throw tooMany(); // concurrent uploads that passed precheck together
  const now = Date.now();
  const stored: Stored = {
    ...owner,
    id: randomUUID(),
    name: safeName(file.originalname),
    size: file.size,
    mimeType: file.mimetype,
    ext: type.ext,
    key: await storage.save(file.buffer, type.ext, STORAGE_PREFIX),
    createdAt: now,
    expiresAt: now + ATTACHMENT_TTL_MS,
  };
  STORE.set(stored.id, stored);
  res.status(201).json(view(stored));
}

/** POST /api/assistant/attachments: multipart field `file`. Mounted with one line in assistant.routes.ts. */
export const attachmentHandlers: RequestHandler[] = [
  requireCarrier,
  requireCarrierRole(['OWNER', 'TRAFFIC_MANAGER'], 'Only the owner or traffic manager can attach files.'),
  precheck,
  uploadSingle('file', ATTACHMENT_MAX_BYTES, 'That file is over 5 MB. Attach a smaller photo or PDF.'),
  asyncHandler(upload),
];

const live = (a: Stored | undefined, owner: Owner): a is Stored =>
  !!a && a.userId === owner.userId && a.companyId === owner.companyId && a.expiresAt > Date.now();

/** The files named in a message body (`attachmentIds`): all must be this user's and unused, or it is a 400. */
export function attachmentsOf(req: Request, body: Record<string, unknown>): AttachmentRef[] {
  const raw = body.attachmentIds;
  if (raw == null) return [];
  if (!Array.isArray(raw) || raw.length > MAX_PER_MESSAGE || raw.some((x) => typeof x !== 'string'))
    throw badRequest(`attachmentIds must be a list of up to ${MAX_PER_MESSAGE} ids.`);
  const owner = ownerOf(req);
  return [...new Set(raw as string[])].map((id) => {
    const a = STORE.get(id);
    if (!live(a, owner)) throw badRequest('An attached file is no longer available. Attach it again.');
    return view(a);
  });
}

/** What the model is told about the files; the message the user sees gets the same line. */
export const withAttachmentNote = (message: string, files: AttachmentRef[]) =>
  files.length
    ? `${message}\n[Attached ${files.length === 1 ? 'file' : 'files'}: ${files.map((f, i) => `${i + 1}. POD photo "${f.name}"`).join(', ')}]`
    : message;

/** The user's unused files, oldest first (used when a turn names no file but an earlier one is still waiting). */
export function waitingAttachments(owner: Owner): AttachmentRef[] {
  return [...STORE.values()]
    .filter((a) => live(a, owner))
    .sort((a, b) => a.createdAt - b.createdAt)
    .map(view);
}

/** The bytes of a file the user owns. Does not consume it: the action does, once it has succeeded. */
export async function readAttachment(owner: Owner, id: string) {
  const a = STORE.get(id);
  if (!live(a, owner))
    throw new HttpError(409, 'ATTACHMENT_GONE', 'The attached file is no longer available. Attach it again.');
  const data = await storage.read(a.key).catch(() => null);
  if (!data) throw new HttpError(409, 'ATTACHMENT_GONE', 'The attached file is no longer available. Attach it again.');
  return { data, ext: a.ext, mimeType: a.mimeType, fileName: a.name };
}

/** Removes a used file (the action stored its own copy). */
export async function consumeAttachment(owner: Owner, id: string) {
  const a = STORE.get(id);
  if (!live(a, owner)) return;
  STORE.delete(id);
  await storage.delete(a.key);
}
